import * as React from 'react';
import { View, TextInput } from 'react-native';
import {
  CheckIcon,
  XIcon,
  MinusIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  ToggleLeftIcon,
  HashIcon,
  TypeIcon,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { Icon } from '@/components/ui/icon';
import { T, Tap, useTheme, radius, space, fontFamily } from '@/lib/design/primitives';
import { tint } from '@/lib/design/tokens';
import type { Event } from '@/types/events';

const TYPE_ICON = { boolean: ToggleLeftIcon, number: HashIcon, string: TypeIcon } as const;

/** A number the user may still be typing ("6." or ".5" are fine mid-entry). */
const NUMBER_DRAFT = /^\d*\.?\d*$/;

const trimNumber = (n: number) => String(Math.round(n * 100) / 100);

interface AnswerRowProps {
  event: Event;
  /** The saved answer, or undefined when the day is not answered. */
  value: string | undefined;
  /** Save an answer; null clears it back to "not answered". */
  onAnswer: (next: string | null) => void;
}

/**
 * One event for one day. Every row starts "not answered" and stays that way
 * until the user answers: nothing is assumed or saved by default.
 *
 * Yes/No has three states (not answered, Yes, No). Tapping the chosen answer
 * again clears it. Numbers and text start blank and can be cleared with ×.
 */
export function AnswerRow({ event, value, onAnswer }: AnswerRowProps) {
  const { c, isDark } = useTheme();
  const answered = value !== undefined && value.trim() !== '';

  // Local draft for typed input, so half-typed numbers and text feel instant.
  const [draft, setDraft] = React.useState(value ?? '');
  React.useEffect(() => setDraft(value ?? ''), [value]);
  const textTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => {
    if (textTimer.current) clearTimeout(textTimer.current);
  }, []);

  const save = (next: string) => onAnswer(next.trim() === '' ? null : next);

  const num = answered ? Number(value) : NaN;
  const status = !answered
    ? 'Not answered'
    : event.type === 'boolean'
      ? value === 'true'
        ? 'Yes'
        : 'No'
      : event.type === 'number'
        ? `${trimNumber(num)}${event.unit ? ` ${event.unit}` : ''}`
        : 'Answered';

  // Idle controls take a soft shade of the event's own colour.
  const soft = tint(event.color, isDark ? 0.22 : 0.12, isDark);

  const pill = (label: string, chosen: boolean, onPress: () => void, glyph: typeof CheckIcon, fill: string) => (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: chosen }}
      accessibilityLabel={`${event.name}: ${label}${chosen ? ', chosen. Tap again to clear' : ''}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        height: 38,
        paddingHorizontal: 12,
        borderRadius: radius.pill,
        backgroundColor: chosen ? fill : soft,
      }}>
      <Icon as={glyph} size={15} color={chosen ? '#FFFFFF' : c.textMuted} />
      <T variant="bodyStrong" style={{ fontSize: 14, color: chosen ? '#FFFFFF' : c.textMuted }}>
        {label}
      </T>
    </Tap>
  );

  const clearButton = answered ? (
    <Tap
      onPress={() => onAnswer(null)}
      accessibilityRole="button"
      accessibilityLabel={`Clear ${event.name}`}
      hitSlop={8}
      style={{
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: soft,
      }}>
      <Icon as={XIcon} size={13} color={c.textMuted} />
    </Tap>
  ) : null;

  return (
    <View
      style={{
        backgroundColor: answered ? tint(event.color, isDark ? 0.1 : 0.06, isDark) : c.surface,
        borderRadius: radius.surface,
        borderWidth: 1,
        borderColor: answered ? tint(event.color, isDark ? 0.4 : 0.32, isDark) : c.line,
        paddingVertical: space.md,
        paddingLeft: space.md,
        paddingRight: space.sm,
        gap: event.type === 'string' ? space.md : 0,
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
        {/* Event badge: its colour, and a glyph for the kind of answer it takes. */}
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: radius.control,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: answered ? event.color : tint(event.color, isDark ? 0.28 : 0.16, isDark),
            marginRight: space.md,
          }}>
          <Icon as={TYPE_ICON[event.type]} size={18} color={answered ? '#FFFFFF' : event.color} />
        </View>

        <View style={{ flex: 1, paddingRight: space.sm }}>
          <T variant="bodyStrong" numberOfLines={1}>
            {event.name}
          </T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 }}>
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: answered ? event.color : 'transparent',
                borderWidth: answered ? 0 : 1.5,
                borderColor: c.textFaint,
              }}
            />
            <T variant="caption" tone={answered ? 'muted' : 'faint'} numberOfLines={2}>
              {status}
            </T>
          </View>
        </View>

        {event.type === 'boolean' ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {pill('Yes', value === 'true', () => onAnswer(value === 'true' ? null : 'true'), CheckIcon, event.color)}
            {pill('No', value === 'false', () => onAnswer(value === 'false' ? null : 'false'), XIcon, isDark ? '#4B5263' : '#5B6475')}
          </View>
        ) : null}

        {event.type === 'number' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {clearButton}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: soft,
                borderRadius: radius.pill,
                height: 40,
              }}>
              <Tap
                onPress={() => save(trimNumber(answered ? Math.max(0, num - 1) : 0))}
                accessibilityRole="button"
                accessibilityLabel={`Decrease ${event.name}`}
                disabled={answered && num <= 0}
                style={{ width: 34, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                <Icon as={MinusIcon} size={16} color={c.text} />
              </Tap>
              <TextInput
                value={draft}
                onChangeText={(next) => {
                  if (!NUMBER_DRAFT.test(next)) return;
                  setDraft(next);
                  if (next === '' || !Number.isNaN(Number(next))) save(next === '.' ? '' : next);
                }}
                keyboardType="decimal-pad"
                placeholder="–"
                placeholderTextColor={c.textFaint}
                selectionColor={c.accent}
                accessibilityLabel={`${event.name}${event.unit ? ` in ${event.unit}` : ''}`}
                style={{
                  width: 48,
                  textAlign: 'center',
                  color: c.text,
                  fontFamily: fontFamily.mono,
                  fontSize: 17,
                  fontWeight: '600',
                  paddingVertical: 0,
                }}
              />
              <Tap
                onPress={() => save(trimNumber(answered ? num + 1 : 1))}
                accessibilityRole="button"
                accessibilityLabel={`Increase ${event.name}`}
                style={{ width: 34, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                <Icon as={PlusIcon} size={16} color={c.text} />
              </Tap>
            </View>
          </View>
        ) : null}

        {event.type === 'string' ? clearButton : null}

        <Tap
          onPress={() => router.push({ pathname: '/edit-event' as any, params: { id: String(event.id) } })}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${event.name}`}
          hitSlop={6}
          style={{ width: 30, height: 34, alignItems: 'center', justifyContent: 'center', marginLeft: 2 }}>
          <Icon as={SlidersHorizontalIcon} size={15} color={c.textFaint} />
        </Tap>
      </View>

      {event.type === 'string' ? (
        <TextInput
          value={draft}
          onChangeText={(next) => {
            setDraft(next);
            if (textTimer.current) clearTimeout(textTimer.current);
            textTimer.current = setTimeout(() => save(next), 400);
          }}
          onBlur={() => {
            if (textTimer.current) clearTimeout(textTimer.current);
            if ((draft ?? '') !== (value ?? '')) save(draft);
          }}
          placeholder="Not answered. Type to answer"
          placeholderTextColor={c.textFaint}
          selectionColor={c.accent}
          multiline
          accessibilityLabel={event.name}
          style={{
            color: c.text,
            fontFamily: fontFamily.sans,
            fontSize: 15,
            minHeight: 42,
            backgroundColor: isDark ? c.surfaceAlt : c.bg,
            borderRadius: radius.control,
            borderWidth: 1,
            borderColor: c.line,
            paddingHorizontal: space.md,
            paddingVertical: 10,
            textAlignVertical: 'top',
          }}
        />
      ) : null}
    </View>
  );
}
