import { Stack } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';
import { GripVerticalIcon, ArrowUpIcon, ArrowDownIcon, ToggleLeftIcon, HashIcon, TypeIcon } from 'lucide-react-native';
import DraggableFlatList, { ScaleDecorator, RenderItemParams } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/ui/icon';
import { T, Tap, useTheme, radius, space } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import { reorderEvents } from '@/db/operations/events';
import { useEventsStore } from '@/lib/stores/events-store';
import { goBack } from '@/lib/navigation';
import { logError } from '@/lib/error-tracker';
import type { Event } from '@/types/events';

const TYPE_ICON = { boolean: ToggleLeftIcon, number: HashIcon, string: TypeIcon } as const;

export default function ReorderEventsScreen() {
  const { events: storeEvents, loadEvents, refreshEvents } = useEventsStore();
  const [events, setEvents] = React.useState<Event[]>([]);
  const [saving, setSaving] = React.useState(false);
  const insets = useSafeAreaInsets();
  const { c, isDark } = useTheme();

  // Opened directly: load the events instead of navigating away before the app is ready.
  React.useEffect(() => {
    if (storeEvents.length === 0) void loadEvents();
  }, []);

  React.useEffect(() => {
    setEvents([...storeEvents].sort((a, b) => a.order - b.order));
  }, [storeEvents]);

  const move = (index: number, by: number) => {
    const to = index + by;
    if (to < 0 || to >= events.length) return;
    const next = [...events];
    [next[index], next[to]] = [next[to], next[index]];
    setEvents(next);
  };

  const arrow = (icon: any, label: string, onPress: () => void, disabled: boolean) => (
    <Tap
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{
        width: 34,
        height: 34,
        borderRadius: radius.control,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.surfaceAlt,
      }}>
      <Icon as={icon} size={16} color={c.text} />
    </Tap>
  );

  const renderItem = ({ item: event, drag, isActive, getIndex }: RenderItemParams<Event>) => {
    const index = getIndex() ?? 0;
    return (
      <ScaleDecorator>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            padding: space.md,
            marginBottom: space.sm,
            borderRadius: radius.surface,
            backgroundColor: c.surface,
            borderWidth: 1,
            borderColor: isActive ? c.accent : c.line,
          }}>
          <Tap onLongPress={drag} delayLongPress={150} accessibilityLabel={`Drag ${event.name}`} hitSlop={8}>
            <Icon as={GripVerticalIcon} size={20} color={c.textFaint} />
          </Tap>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: radius.control,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: tint(event.color, isDark ? 0.28 : 0.16, isDark),
            }}>
            <Icon as={TYPE_ICON[event.type]} size={16} color={event.color} />
          </View>
          <T variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {event.name}
          </T>
          {arrow(ArrowUpIcon, `Move ${event.name} up`, () => move(index, -1), index === 0)}
          {arrow(ArrowDownIcon, `Move ${event.name} down`, () => move(index, 1), index === events.length - 1)}
        </View>
      </ScaleDecorator>
    );
  };

  const save = async () => {
    setSaving(true);
    try {
      await reorderEvents(events.map((e) => e.id));
      await refreshEvents();
      goBack();
    } catch (err) {
      logError(err as Error, { action: 'reorder-events' });
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Reorder events', presentation: 'modal' }} />
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.bg }}>
        <T variant="caption" tone="muted" style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm }}>
          Use the arrows, or press and hold the handle to drag. This is the order on your day list.
        </T>
        <DraggableFlatList
          data={events}
          renderItem={renderItem}
          keyExtractor={(item) => item.id.toString()}
          onDragEnd={({ data }) => setEvents(data)}
          containerStyle={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}
        />
        <View
          style={{
            flexDirection: 'row',
            gap: space.md,
            padding: space.lg,
            paddingBottom: insets.bottom + space.lg,
            borderTopWidth: 1,
            borderTopColor: c.line,
          }}>
          <Tap
            onPress={goBack}
            style={{
              flex: 1,
              height: 50,
              borderRadius: radius.control,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.surface,
              borderWidth: 1,
              borderColor: c.line,
            }}>
            <T variant="bodyStrong">Cancel</T>
          </Tap>
          <Tap
            onPress={save}
            disabled={saving}
            accessibilityRole="button"
            style={{
              flex: 2,
              height: 50,
              borderRadius: radius.control,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.accent,
            }}>
            <T variant="bodyStrong" style={{ color: c.accentText, fontSize: 16 }}>
              {saving ? 'Saving…' : 'Save order'}
            </T>
          </Tap>
        </View>
      </GestureHandlerRootView>
    </>
  );
}
