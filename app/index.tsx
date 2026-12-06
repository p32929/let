import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Skeleton } from '@/components/ui/skeleton';
import { T, Tap, Empty, useTheme, radius, space } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import { Stack, router } from 'expo-router';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  ArrowUpDownIcon,
  BarChart3Icon,
  MoreVerticalIcon,
  CheckCircleIcon,
  CircleDotIcon,
  CircleIcon,
  SunIcon,
  MoonIcon,
  DownloadIcon,
  UploadIcon,
  DatabaseIcon,
  TrashIcon,
  CalendarIcon,
  AlertCircleIcon,
  InfoIcon,
  CalendarClockIcon,
} from 'lucide-react-native';
import Constants from 'expo-constants';
import * as React from 'react';
import { View, ScrollView, Pressable, Platform, Linking } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  runOnJS,
} from 'react-native-reanimated';
import { useColorScheme } from 'nativewind';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEventsStore } from '@/lib/stores/events-store';
import {
  getWeekDays,
  formatDate,
  isToday,
  getNextWeek,
  getPreviousWeek,
  getDayName,
} from '@/lib/date-utils';
import { AnswerRow } from '@/components/answer-row';
import { addSampleData } from '@/lib/sample-data';
import { getEventValuesForDate, getObservedValues, setEventValue } from '@/db/operations/events';
import { exportData, importData, downloadExportFile, readImportFile } from '@/lib/import-export';
import { getEvents as dbGetEvents, deleteEvent } from '@/db/operations/events';
import { Calendar } from '@/components/ui/calendar';
import { logError } from '@/lib/error-tracker';
import { storage } from '@/lib/storage';
import { isOnboardingCompleted } from './onboarding';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function HomeScreen() {
  const [currentWeekDate, setCurrentWeekDate] = React.useState(new Date());
  const [selectedDate, setSelectedDate] = React.useState(new Date());
  const [loadingSampleData, setLoadingSampleData] = React.useState(false);
  const [loadingProgress, setLoadingProgress] = React.useState(0);
  const [loadingMessage, setLoadingMessage] = React.useState('');
  const [showMenu, setShowMenu] = React.useState(false);
  const [showCalendar, setShowCalendar] = React.useState(false);
  const [showImportDialog, setShowImportDialog] = React.useState(false);
  const [showResetDialog, setShowResetDialog] = React.useState(false);
  const [showNoEventsDialog, setShowNoEventsDialog] = React.useState(false);
  const [showSampleDataDialog, setShowSampleDataDialog] = React.useState(false);
  const [showExportSuccessDialog, setShowExportSuccessDialog] = React.useState(false);
  const [showExportErrorDialog, setShowExportErrorDialog] = React.useState(false);
  const [showImportErrorDialog, setShowImportErrorDialog] = React.useState(false);
  const [showImportSuccessDialog, setShowImportSuccessDialog] = React.useState(false);
  const [showAboutDialog, setShowAboutDialog] = React.useState(false);
  const [importSuccessMessage, setImportSuccessMessage] = React.useState('');
  const [isResetting, setIsResetting] = React.useState(false);
  const [importingData, setImportingData] = React.useState(false);
  const [importProgress, setImportProgress] = React.useState(0);
  const [importMessage, setImportMessage] = React.useState('');
  const [clearExisting, setClearExisting] = React.useState(false);
  const [weekEventCompletion, setWeekEventCompletion] = React.useState<
    Record<string, { total: number; completed: number }>
  >({});
  const { events, loadEvents, isLoading } = useEventsStore();
  // The selected day's answers: eventId -> value. A missing key is "not answered".
  const [dayValues, setDayValues] = React.useState<Map<number, string>>(new Map());
  const [dayLoading, setDayLoading] = React.useState(true);
  const { colorScheme, setColorScheme } = useColorScheme();
  const { c, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  // Check if any modal/dialog is showing (excluding menu - menu shouldn't block header buttons)
  const isAnyDialogShowing =
    loadingSampleData ||
    isResetting ||
    importingData ||
    showCalendar ||
    showImportDialog ||
    showResetDialog ||
    showNoEventsDialog ||
    showSampleDataDialog;

  // Check if any blocking dialog is showing (includes menu for other UI elements)
  const isBlockingDialogShowing = isAnyDialogShowing || showMenu;

  // Memoize header right component to prevent re-creation on every render
  const headerRight = React.useCallback(
    () => (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Tap
          onPress={() => setShowMenu(!showMenu)}
          disabled={isAnyDialogShowing}
          accessibilityRole="button"
          accessibilityLabel="Menu"
          style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}>
          <Icon as={MoreVerticalIcon} size={20} color={c.text} />
        </Tap>
        <Tap
          onPress={() => router.push('/add-event')}
          disabled={isAnyDialogShowing}
          accessibilityRole="button"
          accessibilityLabel="Add an event"
          style={{
            width: 36,
            height: 36,
            borderRadius: 999,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: c.accent,
            marginRight: 4,
          }}>
          <Icon as={PlusIcon} size={18} color={c.accentText} />
        </Tap>
      </View>
    ),
    [showMenu, isAnyDialogShowing, c]
  );

  // Memoize screen options
  const screenOptions = React.useMemo(
    () => ({
      title: 'LET',
      headerRight,
    }),
    [headerRight]
  );

  // Animated values for swipe gestures
  const translateX = useSharedValue(0);
  const opacity = useSharedValue(1);

  React.useEffect(() => {
    // Check onboarding and initialize database
    const init = async () => {
      try {
        // Check if onboarding is completed
        const onboardingDone = await isOnboardingCompleted();
        if (!onboardingDone) {
          router.replace('/onboarding');
          return;
        }

        await loadEvents();
      } catch (error) {
        console.error('Failed to initialize:', error);
      }
    };
    init();
  }, []);

  const weekDays = React.useMemo(() => getWeekDays(currentWeekDate), [currentWeekDate]);

  // How many events are answered on each day of the week. Any saved answer
  // counts, including a "No" or a 0: answered is answered.
  const loadWeekCompletion = React.useCallback(async () => {
    if (loadingSampleData || importingData) return; // writing in progress; reload when done
    if (events.length === 0) {
      setWeekEventCompletion({});
      return;
    }
    const ids = new Set(events.map((e) => e.id));
    const rows = await getObservedValues(formatDate(weekDays[0]), formatDate(weekDays[6]));
    const completion: Record<string, { total: number; completed: number }> = {};
    for (const day of weekDays) completion[formatDate(day)] = { total: events.length, completed: 0 };
    for (const row of rows) {
      if (!ids.has(row.eventId) || row.value.trim() === '') continue;
      if (completion[row.date]) completion[row.date].completed++;
    }
    setWeekEventCompletion(completion);
  }, [weekDays, events, loadingSampleData, importingData]);

  React.useEffect(() => {
    void loadWeekCompletion();
  }, [loadWeekCompletion]);

  // Load the selected day's answers in one query.
  const selectedDateStr = formatDate(selectedDate);
  React.useEffect(() => {
    if (loadingSampleData || importingData) return; // writing in progress; reload when done
    let cancelled = false;
    (async () => {
      setDayLoading(true);
      try {
        const rows = await getEventValuesForDate(selectedDateStr);
        if (cancelled) return;
        const next = new Map<number, string>();
        for (const r of rows) if (r.value.trim() !== '') next.set(r.eventId, r.value);
        setDayValues(next);
      } catch (err) {
        logError(err as Error, { action: 'load-day-answers', additionalInfo: { date: selectedDateStr } });
      } finally {
        if (!cancelled) setDayLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedDateStr, events, loadingSampleData, importingData]);

  // Save or clear one answer. The screen updates at once; the week strip follows.
  const handleAnswer = React.useCallback(
    (eventId: number, next: string | null) => {
      setDayValues((prev) => {
        const map = new Map(prev);
        if (next === null) map.delete(eventId);
        else map.set(eventId, next);
        setWeekEventCompletion((wc) => {
          const cur = wc[selectedDateStr];
          if (!cur) return wc;
          return { ...wc, [selectedDateStr]: { ...cur, completed: map.size } };
        });
        return map;
      });
      setEventValue(eventId, selectedDateStr, next ?? '').catch((err) =>
        logError(err as Error, { action: 'save-answer' })
      );
    },
    [selectedDateStr]
  );

  const handlePreviousWeek = () => {
    setCurrentWeekDate(getPreviousWeek(currentWeekDate));
  };

  const handleNextWeek = () => {
    setCurrentWeekDate(getNextWeek(currentWeekDate));
  };

  const handleDaySelect = (date: Date) => {
    setSelectedDate(date);
  };

  const handleLoadSampleDataConfirm = async () => {
    try {
      setShowSampleDataDialog(false);
      setLoadingSampleData(true);
      setLoadingProgress(0);
      setLoadingMessage('Starting...');

      await addSampleData((progress, message) => {
        // Use requestAnimationFrame to ensure UI updates
        requestAnimationFrame(() => {
          setLoadingProgress(progress);
          setLoadingMessage(message);
        });
      });

      requestAnimationFrame(() => {
        setLoadingMessage('Loading events...');
      });
      await loadEvents();
    } catch (error) {
      console.error('Failed to load sample data:', error);
      requestAnimationFrame(() => {
        setLoadingMessage('Error loading sample data');
      });
    } finally {
      requestAnimationFrame(() => {
        setLoadingSampleData(false);
        setLoadingProgress(0);
        setLoadingMessage('');
      });
    }
  };

  const handleResetAllData = async () => {
    try {
      setShowResetDialog(false);
      setIsResetting(true);
      const { getEvents: dbGetEvents, deleteEvent } = await import('@/db/operations/events');
      const existingEvents = await dbGetEvents();
      for (const event of existingEvents) {
        await deleteEvent(event.id);
      }
      await loadEvents();
    } catch (error) {
      console.error('Failed to reset data:', error);
    } finally {
      setIsResetting(false);
    }
  };

  const handleExportData = async () => {
    try {
      setShowMenu(false);
      if (events.length === 0) {
        setShowNoEventsDialog(true);
        return;
      }
      const data = await exportData();
      await downloadExportFile(data);

      // Show success message
      setShowExportSuccessDialog(true);
    } catch (error) {
      // Log error for debugging
      await logError(error, {
        action: 'Export Data',
        component: 'HomeScreen',
        additionalInfo: {
          eventCount: events.length,
          platform: Platform.OS,
        },
      });

      // Show user-friendly error message
      setShowExportErrorDialog(true);
    }
  };

  const handleImportFile = async (event?: any) => {
    // For web, get the file from the event. For mobile, readImportFile handles document picking.
    const file = Platform.OS === 'web' ? event?.target?.files?.[0] : undefined;

    // For web, if no file was selected, return early
    if (Platform.OS === 'web' && !file) return;

    try {
      setImportingData(true);
      setImportProgress(0);
      setImportMessage('Reading file...');

      const data = await readImportFile(file);

      const result = await importData(data, {
        clearExisting,
        onProgress: (progress, message) => {
          setImportProgress(progress);
          setImportMessage(message);
        },
      });

      if (result.success) {
        setImportProgress(95);
        setImportMessage('Reloading events...');
        await loadEvents();

        // Close import dialog and show success dialog
        setShowImportDialog(false);
        setClearExisting(false);
        setImportSuccessMessage(result.message);
        setShowImportSuccessDialog(true);
      } else {
        setImportMessage(`Error: ${result.message}`);
      }
    } catch (error) {
      // Log error for debugging
      await logError(error, {
        action: 'Import Data',
        component: 'HomeScreen',
        additionalInfo: {
          clearExisting,
          platform: Platform.OS,
        },
      });

      setImportMessage('Failed to import data. Error logged.');

      // Show detailed error alert
      setShowImportErrorDialog(true);
    } finally {
      setImportingData(false);
      setImportProgress(0);
      setTimeout(() => setImportMessage(''), 3000);
    }
  };

  const handleOpenImportDialog = () => {
    setShowMenu(false);
    setShowImportDialog(true);
  };

  const handleCalendarDateSelect = (date: Date) => {
    setCurrentWeekDate(date);
    setSelectedDate(date);
    setShowCalendar(false);
  };

  // Swipe gesture for week navigation
  const panGesture = Gesture.Pan()
    .activeOffsetX([-10, 10]) // Only activate after 10px horizontal movement
    .failOffsetY([-10, 10]) // Fail if vertical movement is detected
    .onUpdate((event) => {
      // Only update if horizontal movement is greater than vertical
      if (Math.abs(event.translationX) > Math.abs(event.translationY)) {
        translateX.value = event.translationX;
        // Reduce opacity as user swipes
        opacity.value = 1 - Math.abs(event.translationX) / 400;
      }
    })
    .onEnd((event) => {
      const threshold = 50; // Minimum swipe distance

      if (event.translationX > threshold) {
        // Swipe right - go to previous week
        runOnJS(handlePreviousWeek)();
      } else if (event.translationX < -threshold) {
        // Swipe left - go to next week
        runOnJS(handleNextWeek)();
      }

      // Reset animation
      translateX.value = withSpring(0);
      opacity.value = withSpring(1);
    });

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateX: translateX.value }],
      opacity: opacity.value,
    };
  });

  return (
    <>
      <Stack.Screen options={screenOptions} />

      <View style={{ flex: 1, backgroundColor: c.bg }}>
        {/* Week strip. Each day shows how much of it is answered as a small
            ring, so the strip is a date picker and a progress view at once. */}
        <View
          style={{
            paddingHorizontal: space.lg,
            paddingTop: space.sm,
            paddingBottom: space.md,
            maxWidth: 760,
            width: '100%',
            alignSelf: 'center',
          }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: space.md,
            }}>
            <Tap
              onPress={handlePreviousWeek}
              disabled={isBlockingDialogShowing}
              accessibilityRole="button"
              accessibilityLabel="Previous week"
              style={{
                width: 36,
                height: 36,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 999,
                backgroundColor: c.surface,
                borderWidth: 1,
                borderColor: c.line,
              }}>
              <Icon as={ChevronLeftIcon} size={18} color={c.text} />
            </Tap>

            <Tap
              onPress={() => setShowCalendar(true)}
              disabled={isBlockingDialogShowing}
              accessibilityRole="button"
              accessibilityLabel="Pick a date"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: space.md,
                height: 36,
                borderRadius: 999,
              }}>
              <Icon as={CalendarIcon} size={15} color={c.textMuted} />
              <T variant="bodyStrong">
                {formatDate(weekDays[0], 'MMM d')} – {formatDate(weekDays[6], 'MMM d, yyyy')}
              </T>
            </Tap>

            <Tap
              onPress={handleNextWeek}
              disabled={isBlockingDialogShowing}
              accessibilityRole="button"
              accessibilityLabel="Next week"
              style={{
                width: 36,
                height: 36,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 999,
                backgroundColor: c.surface,
                borderWidth: 1,
                borderColor: c.line,
              }}>
              <Icon as={ChevronRightIcon} size={18} color={c.text} />
            </Tap>
          </View>

          {/* Swipe the day row left or right to change week. */}
          <GestureDetector gesture={panGesture}>
          <Animated.View style={[{ flexDirection: 'row', gap: 6 }, animatedStyle]}>
            {weekDays.map((day) => {
              const dateStr = formatDate(day);
              const selected = dateStr === selectedDateStr;
              const today = isToday(day);
              const isFuture = day > new Date() && !today;
              const completion = weekEventCompletion[dateStr];
              const done = completion?.completed ?? 0;
              const total = completion?.total ?? 0;
              const full = total > 0 && done >= total;

              return (
                <Tap
                  key={dateStr}
                  onPress={() => !isFuture && handleDaySelect(day)}
                  disabled={isFuture || isBlockingDialogShowing}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${formatDate(day, 'EEEE, MMMM d')}${total ? `, ${done} of ${total} answered` : ''}`}
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    paddingTop: space.sm,
                    paddingBottom: space.sm,
                    borderRadius: 22,
                    backgroundColor: selected ? c.accent : c.surface,
                    borderWidth: today && !selected ? 2 : 0,
                    borderColor: c.accent,
                    opacity: isFuture ? 0.35 : 1,
                  }}>
                  <T
                    variant="micro"
                    uppercase
                    style={{ color: selected ? c.accentText : today ? c.accent : c.textFaint }}>
                    {getDayName(day)}
                  </T>
                  <T
                    variant="bodyStrong"
                    style={{ marginTop: 2, fontSize: 17, color: selected ? c.accentText : c.text }}>
                    {formatDate(day, 'd')}
                  </T>
                  {/* Answered share: an empty ring, a part-filled bar, or a full dot. */}
                  <View
                    style={{
                      marginTop: 6,
                      width: 18,
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: selected ? tint(c.accentText, 0.3, isDark) : c.surfaceAlt,
                      overflow: 'hidden',
                    }}>
                    <View
                      style={{
                        height: 4,
                        width: `${total ? Math.round((done / total) * 100) : 0}%`,
                        borderRadius: 2,
                        backgroundColor: selected ? c.accentText : full ? c.positive : c.accent,
                      }}
                    />
                  </View>
                </Tap>
              );
            })}
          </Animated.View>
          </GestureDetector>
        </View>

        {/* The selected day's events */}
        <KeyboardAwareScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            paddingHorizontal: space.lg,
            paddingTop: space.sm,
            paddingBottom: insets.bottom + 40,
            maxWidth: 760,
            width: '100%',
            alignSelf: 'center',
          }}
          showsVerticalScrollIndicator={false}
          bottomOffset={20}>
          {/* Day header: a tonal hero card, Material 3 Expressive style. */}
          <View
            style={{
              marginBottom: space.lg,
              padding: space.lg,
              borderRadius: 28,
              backgroundColor: c.accentSoft,
            }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <T variant="display" style={{ color: c.accentOnSoft, fontSize: 30, lineHeight: 36 }}>
                  {isToday(selectedDate) ? 'Today' : formatDate(selectedDate, 'EEEE')}
                </T>
                <T variant="caption" style={{ color: c.accentOnSoft, opacity: 0.8 }}>
                  {formatDate(selectedDate, 'EEEE, MMMM d, yyyy')}
                </T>
              </View>
              {events.length > 0 ? (
                <View
                  style={{
                    minWidth: 76,
                    height: 76,
                    borderRadius: 38,
                    paddingHorizontal: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: dayValues.size >= events.length ? c.positive : c.accent,
                  }}>
                  <T variant="title" style={{ color: dayValues.size >= events.length ? '#FFFFFF' : c.accentText }}>
                    {dayValues.size}/{events.length}
                  </T>
                  <T variant="micro" style={{ color: dayValues.size >= events.length ? '#FFFFFF' : c.accentText, opacity: 0.85 }}>
                    answered
                  </T>
                </View>
              ) : null}
            </View>
            {events.length > 0 ? (
              <View
                style={{
                  marginTop: space.md,
                  height: 10,
                  borderRadius: 5,
                  backgroundColor: c.surface,
                  overflow: 'hidden',
                }}>
                <View
                  style={{
                    height: 10,
                    borderRadius: 5,
                    width: `${Math.round((dayValues.size / events.length) * 100)}%`,
                    backgroundColor: dayValues.size >= events.length ? c.positive : c.accent,
                  }}
                />
              </View>
            ) : null}
          </View>

          {isLoading || isResetting || (dayLoading && events.length > 0) ? (
            <View style={{ gap: space.md }}>
              {[0, 1, 2, 3].map((i) => (
                <View
                  key={i}
                  style={{
                    height: 70,
                    borderRadius: radius.surface,
                    backgroundColor: c.surface,
                    borderWidth: 1,
                    borderColor: c.line,
                  }}
                />
              ))}
            </View>
          ) : events.length === 0 ? (
            <View
              style={{
                alignItems: 'center',
                paddingVertical: space.xxl,
                paddingHorizontal: space.lg,
                borderRadius: radius.surface,
                backgroundColor: c.surface,
                borderWidth: 1,
                borderColor: c.line,
              }}>
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 18,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: c.accentSoft,
                  marginBottom: space.lg,
                }}>
                <Icon as={PlusIcon} size={26} color={c.accent} />
              </View>
              <T variant="heading" style={{ textAlign: 'center' }}>
                Nothing tracked yet
              </T>
              <T
                variant="body"
                tone="muted"
                style={{ textAlign: 'center', marginTop: space.sm, maxWidth: 320 }}>
                Add the first thing you want to keep an eye on: sleep, mood, workouts, anything you can answer once a day.
              </T>
              <Tap
                onPress={() => router.push('/add-event')}
                accessibilityRole="button"
                style={{
                  marginTop: space.xl,
                  height: 46,
                  paddingHorizontal: space.xl,
                  borderRadius: radius.control,
                  backgroundColor: c.accent,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.sm,
                }}>
                <Icon as={PlusIcon} size={18} color={c.accentText} />
                <T variant="bodyStrong" style={{ color: c.accentText }}>
                  Add your first event
                </T>
              </Tap>
              <Tap
                onPress={() => setShowSampleDataDialog(true)}
                accessibilityRole="button"
                style={{ marginTop: space.md, paddingVertical: space.sm, paddingHorizontal: space.md }}>
                <T variant="bodyStrong" tone="accent">
                  Or try it with sample data
                </T>
              </Tap>
            </View>
          ) : (
            <View style={{ gap: space.sm + 2 }}>
              {events.map((event) => (
                <AnswerRow
                  key={event.id}
                  event={event}
                  value={dayValues.get(event.id)}
                  onAnswer={(next) => handleAnswer(event.id, next)}
                />
              ))}
              <T variant="caption" tone="faint" style={{ textAlign: 'center', marginTop: space.md }}>
                Only what you answer is saved. Tap a chosen answer again to clear it.
              </T>
            </View>
          )}
        </KeyboardAwareScrollView>

        {/* Overflow menu. One list, hairline separated, destructive action
            set apart at the bottom rather than coloured mid-list. */}
        {showMenu && (
          <>
            <Pressable
              style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 99 }}
              onPress={() => setShowMenu(false)}
            />
            <View
              style={{
                position: 'absolute',
                top: 8,
                right: space.lg,
                minWidth: 236,
                zIndex: 100,
                backgroundColor: c.surface,
                borderRadius: radius.surface,
                borderWidth: 1,
                borderColor: c.lineStrong,
                overflow: 'hidden',
                elevation: 12,
              }}>
              {(
                [
                  { icon: BarChart3Icon, label: 'Insights', route: '/insights', needsEvents: true },
                  { icon: CalendarClockIcon, label: 'Forecast', route: '/forecast', needsEvents: true },
                  {
                    icon: ArrowUpDownIcon,
                    label: 'Reorder events',
                    route: '/reorder-events',
                    needsEvents: true,
                  },
                ] as const
              ).map((item, i) => (
                <View key={item.label}>
                  {i > 0 ? (
                    <View style={{ height: 1, backgroundColor: c.line, marginLeft: 48 }} />
                  ) : null}
                  <Tap
                    onPress={() => {
                      setShowMenu(false);
                      if (item.needsEvents && events.length === 0) setShowNoEventsDialog(true);
                      else router.push(item.route as any);
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: space.md,
                      paddingHorizontal: space.lg,
                      paddingVertical: 13,
                    }}>
                    <Icon as={item.icon} size={17} color={c.textMuted} />
                    <T variant="body">{item.label}</T>
                  </Tap>
                </View>
              ))}

              <View style={{ height: 1, backgroundColor: c.line }} />

              <Tap
                onPress={handleExportData}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingHorizontal: space.lg,
                  paddingVertical: 13,
                }}>
                <Icon as={DownloadIcon} size={17} color={c.textMuted} />
                <T variant="body">Export data</T>
              </Tap>
              <View style={{ height: 1, backgroundColor: c.line, marginLeft: 48 }} />
              <Tap
                onPress={handleOpenImportDialog}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingHorizontal: space.lg,
                  paddingVertical: 13,
                }}>
                <Icon as={UploadIcon} size={17} color={c.textMuted} />
                <T variant="body">Import data</T>
              </Tap>
              <View style={{ height: 1, backgroundColor: c.line, marginLeft: 48 }} />
              <Tap
                onPress={() => {
                  setShowMenu(false);
                  setShowSampleDataDialog(true);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingHorizontal: space.lg,
                  paddingVertical: 13,
                }}>
                <Icon as={DatabaseIcon} size={17} color={c.textMuted} />
                <T variant="body">Load sample data</T>
              </Tap>

              <View style={{ height: 1, backgroundColor: c.line }} />

              <Tap
                onPress={() => {
                  setShowMenu(false);
                  const next = colorScheme === 'dark' ? 'light' : 'dark';
                  setColorScheme(next);
                  void storage.setItem('color-scheme', next); // remembered across restarts
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingHorizontal: space.lg,
                  paddingVertical: 13,
                }}>
                <Icon
                  as={colorScheme === 'dark' ? SunIcon : MoonIcon}
                  size={17}
                  color={c.textMuted}
                />
                <T variant="body">{colorScheme === 'dark' ? 'Light mode' : 'Dark mode'}</T>
              </Tap>
              <View style={{ height: 1, backgroundColor: c.line, marginLeft: 48 }} />
              <Tap
                onPress={() => {
                  setShowMenu(false);
                  router.push('/crash-reports' as any);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingHorizontal: space.lg,
                  paddingVertical: 13,
                }}>
                <Icon as={AlertCircleIcon} size={17} color={c.textMuted} />
                <T variant="body">Crash reports</T>
              </Tap>
              <View style={{ height: 1, backgroundColor: c.line, marginLeft: 48 }} />
              <Tap
                onPress={() => {
                  setShowMenu(false);
                  setShowAboutDialog(true);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingHorizontal: space.lg,
                  paddingVertical: 13,
                }}>
                <Icon as={InfoIcon} size={17} color={c.textMuted} />
                <T variant="body" tone="muted" mono>
                  v{Constants.expoConfig?.version ?? ''}
                </T>
              </Tap>

              <View style={{ height: 1, backgroundColor: c.line }} />

              <Tap
                onPress={() => {
                  setShowMenu(false);
                  setShowResetDialog(true);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingHorizontal: space.lg,
                  paddingVertical: 13,
                  backgroundColor: tint(c.negative, 0.06, isDark),
                }}>
                <Icon as={TrashIcon} size={17} color={c.negative} />
                <T variant="body" tone="negative">
                  Reset all data
                </T>
              </Tap>
            </View>
          </>
        )}

        {/* No Events Dialog */}
        {showNoEventsDialog && (
          <View className="absolute inset-0 z-[100] items-center justify-center bg-black/50 p-4">
            <Pressable className="absolute inset-0" onPress={() => setShowNoEventsDialog(false)} />
            <View className="w-full max-w-md rounded-lg border border-[#F3E5D6] bg-white p-6 dark:border-[#31291E] dark:bg-[#261E14]">
              <Text className="mb-2 text-xl font-bold text-[#221A10] dark:text-[#F0E0CF]">
                No Events Found
              </Text>
              <Text className="mb-4 text-[#534432] dark:text-[#D8C3AB]">
                You need to add at least one event before accessing this feature. Tap the + button
                to create your first event.
              </Text>
              <View className="flex-row gap-3">
                <Button
                  variant="outline"
                  onPress={() => setShowNoEventsDialog(false)}
                  className="flex-1">
                  <Text>Cancel</Text>
                </Button>
                <Button
                  onPress={() => {
                    setShowNoEventsDialog(false);
                    router.push('/add-event');
                  }}
                  className="flex-1">
                  <Text>Add Event</Text>
                </Button>
              </View>
            </View>
          </View>
        )}

        {/* Sample Data Confirmation Dialog */}
        {showSampleDataDialog && (
          <View className="absolute inset-0 z-[100] items-center justify-center bg-black/50 p-4">
            <Pressable
              className="absolute inset-0"
              onPress={() => setShowSampleDataDialog(false)}
            />
            <View className="w-full max-w-md rounded-lg border border-[#F3E5D6] bg-white p-6 dark:border-[#31291E] dark:bg-[#261E14]">
              <Text className="mb-2 text-xl font-bold text-[#221A10] dark:text-[#F0E0CF]">
                Try it with sample data?
              </Text>
              <Text className="mb-4 text-[#534432] dark:text-[#D8C3AB]">
                Adds three months of a simulated life across 9 everyday events: sleep, mood,
                exercise, coffee, drinks, eating out, screen time and where you worked. It has
                office days, weekends, a payday and an off week, so the findings have something real
                to find. Takes a few seconds.
              </Text>
              <View className="flex-row gap-3">
                <Button
                  variant="outline"
                  onPress={() => setShowSampleDataDialog(false)}
                  className="flex-1">
                  <Text>Cancel</Text>
                </Button>
                <Button onPress={handleLoadSampleDataConfirm} className="flex-1">
                  <Text>Load Sample</Text>
                </Button>
              </View>
            </View>
          </View>
        )}

        {/* Reset Confirmation Dialog */}
        {showResetDialog && (
          <View className="absolute inset-0 z-[100] items-center justify-center bg-black/50 p-4">
            <Pressable className="absolute inset-0" onPress={() => setShowResetDialog(false)} />
            <View className="w-full max-w-md rounded-lg border border-[#F3E5D6] bg-white p-6 dark:border-[#31291E] dark:bg-[#261E14]">
              <Text className="mb-2 text-xl font-bold text-[#221A10] dark:text-[#F0E0CF]">
                Reset All Data?
              </Text>
              <Text className="mb-4 text-[#534432] dark:text-[#D8C3AB]">
                This will permanently delete all events and tracking data. This action cannot be
                undone.
              </Text>
              <View className="flex-row gap-3">
                <Button
                  variant="outline"
                  onPress={() => setShowResetDialog(false)}
                  className="flex-1">
                  <Text>Cancel</Text>
                </Button>
                <Button variant="destructive" onPress={handleResetAllData} className="flex-1">
                  <Text>Reset All</Text>
                </Button>
              </View>
            </View>
          </View>
        )}

        {/* Loading Progress Overlay */}
        {loadingSampleData && (
          <View className="absolute inset-0 z-[100] items-center justify-center bg-black/70 p-4">
            <View className="w-full max-w-md rounded-lg border border-[#F3E5D6] bg-white p-6 dark:border-[#31291E] dark:bg-[#261E14]">
              <Text className="mb-4 text-center text-xl font-bold text-[#221A10] dark:text-[#F0E0CF]">
                Loading Sample Data
              </Text>

              {/* Progress Bar */}
              <View className="mb-4">
                <View className="h-3 overflow-hidden rounded-full bg-[#F6E6D5] dark:bg-[#3C3328]">
                  <View
                    className="h-full bg-[#665395] transition-all duration-300 dark:bg-[#D0BCFF]"
                    style={{ width: `${loadingProgress}%` }}
                  />
                </View>
              </View>

              {/* Progress Text */}
              <Text className="mb-2 text-center text-[#534432] dark:text-[#D8C3AB]">
                {loadingProgress}% Complete
              </Text>
              <Text className="text-center text-sm text-[#534432] dark:text-[#D8C3AB]">
                {loadingMessage}
              </Text>

              {/* Additional Info */}
              <Text className="mt-4 text-center text-xs text-[#534432] dark:text-[#D8C3AB]">
                Generating three months of history
              </Text>
            </View>
          </View>
        )}

        {/* Calendar Dialog */}
        {showCalendar && (
          <View className="absolute inset-0 z-[100] items-center justify-center bg-black/50 p-4">
            <Pressable
              className="absolute inset-0 bg-transparent"
              onPress={() => setShowCalendar(false)}
            />
            <View className="w-full max-w-sm">
              <Calendar
                selectedDate={selectedDate}
                onSelectDate={handleCalendarDateSelect}
                onClose={() => setShowCalendar(false)}
              />
            </View>
          </View>
        )}

        {/* Import Dialog */}
        {showImportDialog && (
          <View className="absolute inset-0 z-[100] items-center justify-center bg-black/50 p-4">
            <Pressable
              className="absolute inset-0"
              onPress={() => {
                if (!importingData) {
                  setShowImportDialog(false);
                  setClearExisting(false);
                }
              }}
            />
            <View className="w-full max-w-md rounded-lg border border-[#F3E5D6] bg-white p-6 dark:border-[#31291E] dark:bg-[#261E14]">
              <Text className="mb-2 text-xl font-bold text-[#221A10] dark:text-[#F0E0CF]">
                Import Data
              </Text>
              <Text className="mb-4 text-[#534432] dark:text-[#D8C3AB]">
                Upload a backup file to restore your events, tracking data, and settings.
              </Text>

              {!importingData ? (
                <>
                  {/* Clear Existing Data Checkbox */}
                  <Pressable
                    className="mb-4 flex-row items-center rounded-lg bg-[#F6E6D5]/30 p-3 dark:bg-[#3C3328]/30"
                    onPress={() => setClearExisting(!clearExisting)}>
                    <View
                      className={`mr-3 h-5 w-5 items-center justify-center rounded border-2 ${
                        clearExisting
                          ? 'border-[#665395] bg-[#665395] dark:border-[#D0BCFF] dark:bg-[#D0BCFF]'
                          : 'border-[#85745F] dark:border-[#A08E78]'
                      }`}>
                      {clearExisting && (
                        <Icon
                          as={CheckCircleIcon}
                          className="size-3 text-[#FFFFFF] dark:text-[#191209]"
                        />
                      )}
                    </View>
                    <View className="flex-1">
                      <Text className="font-medium text-[#221A10] dark:text-[#F0E0CF]">
                        Clear existing data
                      </Text>
                      <Text className="text-xs text-[#534432] dark:text-[#D8C3AB]">
                        Delete all current events before importing
                      </Text>
                    </View>
                  </Pressable>

                  {/* File Input */}
                  <View className="mb-4">
                    {Platform.OS === 'web' && (
                      <input
                        type="file"
                        accept=".json"
                        onChange={handleImportFile}
                        style={{ display: 'none' }}
                        id="import-file-input"
                      />
                    )}
                    <Button
                      onPress={() => {
                        if (Platform.OS === 'web') {
                          // @ts-ignore - web only
                          document.getElementById('import-file-input')?.click();
                        } else {
                          // On mobile, readImportFile will open document picker
                          handleImportFile();
                        }
                      }}
                      className="w-full">
                      <Icon as={UploadIcon} className="mr-2 size-4" />
                      <Text>Choose File</Text>
                    </Button>
                  </View>

                  <Button
                    variant="outline"
                    onPress={() => {
                      setShowImportDialog(false);
                      setClearExisting(false);
                    }}
                    className="w-full">
                    <Text>Cancel</Text>
                  </Button>
                </>
              ) : (
                <>
                  {/* Progress Bar */}
                  <View className="mb-4">
                    <View className="h-3 overflow-hidden rounded-full bg-[#F6E6D5] dark:bg-[#3C3328]">
                      <View
                        className="h-full bg-[#665395] transition-all duration-300 dark:bg-[#D0BCFF]"
                        style={{ width: `${importProgress}%` }}
                      />
                    </View>
                  </View>

                  {/* Progress Text */}
                  <Text className="mb-2 text-center text-[#534432] dark:text-[#D8C3AB]">
                    {importProgress}% Complete
                  </Text>
                  <Text className="text-center text-sm text-[#534432] dark:text-[#D8C3AB]">
                    {importMessage}
                  </Text>
                </>
              )}
            </View>
          </View>
        )}

        {/* Export Success Dialog */}
        <AlertDialog open={showExportSuccessDialog} onOpenChange={setShowExportSuccessDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Export Successful</AlertDialogTitle>
              <AlertDialogDescription>
                Your data has been exported successfully!
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction onPress={() => setShowExportSuccessDialog(false)}>
                <Text>OK</Text>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Export Error Dialog */}
        <AlertDialog open={showExportErrorDialog} onOpenChange={setShowExportErrorDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Export Failed</AlertDialogTitle>
              <AlertDialogDescription>
                Failed to export data. The error has been logged. You can view crash reports from
                the menu.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction
                onPress={() => {
                  setShowExportErrorDialog(false);
                  router.push('/crash-reports');
                }}>
                <Text>View Reports</Text>
              </AlertDialogAction>
              <AlertDialogAction onPress={() => setShowExportErrorDialog(false)}>
                <Text>OK</Text>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Import Error Dialog */}
        <AlertDialog open={showImportErrorDialog} onOpenChange={setShowImportErrorDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Import Failed</AlertDialogTitle>
              <AlertDialogDescription>
                Failed to import data. The error has been logged. You can view crash reports from
                the menu.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction
                onPress={() => {
                  setShowImportErrorDialog(false);
                  setShowImportDialog(false);
                  router.push('/crash-reports');
                }}>
                <Text>View Reports</Text>
              </AlertDialogAction>
              <AlertDialogAction onPress={() => setShowImportErrorDialog(false)}>
                <Text>OK</Text>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Import Success Dialog */}
        <AlertDialog open={showImportSuccessDialog} onOpenChange={setShowImportSuccessDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Import Successful</AlertDialogTitle>
              <AlertDialogDescription>{importSuccessMessage}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction onPress={() => setShowImportSuccessDialog(false)}>
                <Text>OK</Text>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* About Dialog */}
        {showAboutDialog && (
          <View className="absolute inset-0 z-[100] items-center justify-center bg-black/50 p-4">
            <Pressable className="absolute inset-0" onPress={() => setShowAboutDialog(false)} />
            <View className="w-full max-w-md rounded-lg border border-[#F3E5D6] bg-white p-6 dark:border-[#31291E] dark:bg-[#261E14]">
              <Text className="mb-1 text-center text-2xl font-bold text-[#221A10] dark:text-[#F0E0CF]">
                LET
              </Text>
              <Text className="mb-4 text-center text-sm text-[#534432] dark:text-[#D8C3AB]">
                Life Events Tracker
              </Text>
              <Text className="mb-1 text-center text-[#534432] dark:text-[#D8C3AB]">
                Version {Constants.expoConfig?.version ?? ''}
                {Constants.expoConfig?.android?.versionCode
                  ? ` (build ${Constants.expoConfig.android.versionCode})`
                  : ''}
              </Text>
              <View className="my-4 border-t border-[#F3E5D6] dark:border-[#31291E]" />
              <Text className="mb-3 text-center font-semibold text-[#221A10] dark:text-[#F0E0CF]">
                Created by p32929
              </Text>
              <View className="mb-4 gap-2">
                <View className="flex-row items-center justify-center">
                  <Text className="text-[#534432] dark:text-[#D8C3AB]">GitHub: </Text>
                  <Pressable onPress={() => Linking.openURL('https://github.com/p32929')}>
                    <Text className="text-blue-500 underline">https://github.com/p32929</Text>
                  </Pressable>
                </View>
                <View className="flex-row items-center justify-center">
                  <Text className="text-[#534432] dark:text-[#D8C3AB]">Portfolio: </Text>
                  <Pressable onPress={() => Linking.openURL('https://p32929.github.io')}>
                    <Text className="text-blue-500 underline">https://p32929.github.io</Text>
                  </Pressable>
                </View>
                <View className="flex-row items-center justify-center">
                  <Text className="text-[#534432] dark:text-[#D8C3AB]">Repository: </Text>
                  <Pressable onPress={() => Linking.openURL('https://github.com/p32929/let')}>
                    <Text className="text-blue-500 underline">https://github.com/p32929/let</Text>
                  </Pressable>
                </View>
              </View>
              <Button
                variant="outline"
                onPress={() => setShowAboutDialog(false)}
                className="w-full">
                <Text>Close</Text>
              </Button>
            </View>
          </View>
        )}
      </View>
    </>
  );
}
