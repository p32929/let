import { Stack, router } from 'expo-router';
import * as React from 'react';
import { View, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckIcon, XIcon, CircleIcon, ArrowRightIcon, ArrowLeftIcon } from 'lucide-react-native';
import { Icon } from '@/components/ui/icon';
import { T, Tap, useTheme, radius, space } from '@/lib/design/primitives';
import { storage } from '@/lib/storage';

const ONBOARDING_KEY = 'onboarding_completed';

const TRACKABLE_ITEMS = [
  { emoji: '📊', title: 'Daily Habits', description: 'Exercise, meditation, reading, water intake, and more' },
  { emoji: '💪', title: 'Health & Fitness', description: 'Sleep hours, workouts, meals, medications' },
  { emoji: '🎯', title: 'Goals & Milestones', description: 'Track progress towards your personal and professional goals' },
  { emoji: '😊', title: 'Mood & Wellbeing', description: 'Daily mood, energy levels, gratitude moments' },
  { emoji: '📝', title: 'Life Events', description: 'Important moments, achievements, experiences' },
];

const COMMITMENTS = [
  { emoji: '🌟', text: 'When you become successful and capable, you will dedicate yourself to helping others achieve their potential.' },
  { emoji: '🤝', text: 'You commit to positively impacting at least a million lives - whether through your work, words, actions, or example.' },
  { emoji: '💫', text: 'You will inspire and call others towards goodness, spreading positivity and helping build a better world.' },
  { emoji: '📚', text: 'You will share your knowledge freely for the betterment of everyone around you, holding nothing back that could help others grow.' },
  { emoji: '🙏', text: 'You will remain humble in success and grateful in all circumstances, never forgetting those who helped you along the way.' },
  { emoji: '❤️', text: 'You promise to use your success not just for yourself, but as a force for good in the lives of others.' },
];

const QUOTE = '"The best among you are those who bring the greatest benefit to others."';

const STEPS = 3;

/**
 * First run, in three short steps instead of one long page: what LET is, how
 * answering works, and the commitment. The commitment has its own page so it
 * is read, without a forced scroll or a countdown.
 */
export default function OnboardingScreen() {
  const [step, setStep] = React.useState(0);
  const insets = useSafeAreaInsets();
  const { c } = useTheme();

  const handleAccept = async () => {
    await storage.setItem(ONBOARDING_KEY, 'true');
    router.replace('/');
  };

  const answerExample = (label: string, glyph: typeof CheckIcon, fill: string | null, note: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          height: 34,
          minWidth: 112,
          paddingHorizontal: 12,
          borderRadius: radius.control,
          backgroundColor: fill ?? c.surfaceAlt,
          borderWidth: 1,
          borderColor: fill ?? c.line,
        }}>
        <Icon as={glyph} size={14} color={fill ? '#FFFFFF' : c.textMuted} />
        <T variant="bodyStrong" style={{ fontSize: 14, color: fill ? '#FFFFFF' : c.textMuted }}>
          {label}
        </T>
      </View>
      <T variant="caption" tone="muted" style={{ flex: 1 }}>
        {note}
      </T>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <ScrollView
          contentContainerStyle={{
            padding: space.xl,
            paddingTop: space.xxl,
            maxWidth: 560,
            width: '100%',
            alignSelf: 'center',
            flexGrow: 1,
          }}>
          {/* Step dots */}
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: space.xxl }}>
            {Array.from({ length: STEPS }, (_, i) => (
              <View
                key={i}
                style={{
                  height: 6,
                  width: i === step ? 22 : 6,
                  borderRadius: 3,
                  backgroundColor: i <= step ? c.accent : c.line,
                }}
              />
            ))}
          </View>

          {step === 0 ? (
            <View style={{ gap: space.lg }}>
              <View
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 20,
                  backgroundColor: c.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <T variant="title" style={{ color: c.accentText }}>
                  LET
                </T>
              </View>
              <T variant="display">Life Events Tracker</T>
              <T variant="body" tone="muted" style={{ fontSize: 17, lineHeight: 26 }}>
                A simple way to log your days and find the patterns behind your best ones. Everything stays on your device, with no account.
              </T>
              <View style={{ gap: space.md, marginTop: space.md }}>
                {TRACKABLE_ITEMS.map((item) => (
                  <View
                    key={item.title}
                    style={{
                      flexDirection: 'row',
                      gap: space.md,
                      alignItems: 'center',
                      padding: space.md,
                      borderRadius: radius.surface,
                      backgroundColor: c.surface,
                      borderWidth: 1,
                      borderColor: c.line,
                    }}>
                    <T variant="title">{item.emoji}</T>
                    <View style={{ flex: 1 }}>
                      <T variant="bodyStrong">{item.title}</T>
                      <T variant="caption" tone="muted">
                        {item.description}
                      </T>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {step === 1 ? (
            <View style={{ gap: space.lg }}>
              <T variant="display">You answer, LET learns</T>
              <T variant="body" tone="muted" style={{ fontSize: 17, lineHeight: 26 }}>
                Each day starts empty. Only what you answer is saved, so a day you skip is never counted as a "no".
              </T>
              <View
                style={{
                  gap: space.md,
                  padding: space.lg,
                  borderRadius: radius.surface,
                  backgroundColor: c.surface,
                  borderWidth: 1,
                  borderColor: c.line,
                }}>
                {answerExample('Not answered', CircleIcon, null, 'Nothing saved. Skipped days are left out of your stats.')}
                {answerExample('Yes', CheckIcon, c.accent, 'Tap Yes or No. Tap it again to clear it.')}
                {answerExample('No', XIcon, '#5B6475', 'A real "no" is saved and counted.')}
              </View>
              <T variant="body" tone="muted">
                Track yes/no habits, numbers like hours slept, or short notes. After a few weeks, Insights and Forecast show what tends to go together and what is likely next.
              </T>
            </View>
          ) : null}

          {step === 2 ? (
            <View style={{ gap: space.lg }}>
              <T variant="display">A Commitment to Goodness</T>
              <T variant="body" tone="muted">
                By using this app, you agree to the following commitment:
              </T>
              <View
                style={{
                  gap: space.md,
                  padding: space.lg,
                  borderRadius: radius.surface,
                  backgroundColor: c.surface,
                  borderWidth: 1,
                  borderColor: c.line,
                }}>
                {COMMITMENTS.map((item) => (
                  <View key={item.text} style={{ flexDirection: 'row', gap: space.md }}>
                    <T variant="heading">{item.emoji}</T>
                    <T variant="body" style={{ flex: 1 }}>
                      {item.text}
                    </T>
                  </View>
                ))}
              </View>
              <T variant="body" tone="muted" style={{ fontStyle: 'italic', textAlign: 'center' }}>
                {QUOTE}
              </T>
            </View>
          ) : null}
        </ScrollView>

        {/* Navigation */}
        <View
          style={{
            flexDirection: 'row',
            gap: space.md,
            padding: space.lg,
            borderTopWidth: 1,
            borderTopColor: c.line,
            maxWidth: 560,
            width: '100%',
            alignSelf: 'center',
          }}>
          {step > 0 ? (
            <Tap
              onPress={() => setStep(step - 1)}
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={{
                height: 50,
                width: 50,
                borderRadius: radius.control,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: c.surface,
                borderWidth: 1,
                borderColor: c.line,
              }}>
              <Icon as={ArrowLeftIcon} size={18} color={c.text} />
            </Tap>
          ) : null}
          <Tap
            onPress={() => (step < STEPS - 1 ? setStep(step + 1) : handleAccept())}
            accessibilityRole="button"
            style={{
              flex: 1,
              height: 50,
              borderRadius: radius.control,
              backgroundColor: c.accent,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: space.sm,
            }}>
            <T variant="bodyStrong" style={{ color: c.accentText, fontSize: 16 }}>
              {step < STEPS - 1 ? 'Next' : 'I Accept & Commit to Goodness'}
            </T>
            {step < STEPS - 1 ? <Icon as={ArrowRightIcon} size={18} color={c.accentText} /> : null}
          </Tap>
        </View>
      </View>
    </>
  );
}

// Export functions
export async function isOnboardingCompleted(): Promise<boolean> {
  const value = await storage.getItem(ONBOARDING_KEY);
  return value === 'true';
}

export async function resetOnboarding(): Promise<void> {
  await storage.removeItem(ONBOARDING_KEY);
}
