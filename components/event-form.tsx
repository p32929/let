import * as React from 'react';
import { View, TextInput } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckIcon, HashIcon, TypeIcon, ToggleLeftIcon, LockIcon } from 'lucide-react-native';
import { Icon } from '@/components/ui/icon';
import { T, Tap, useTheme, radius, space, fontFamily } from '@/lib/design/primitives';
import { EVENT_COLORS, tint } from '@/lib/design/tokens';
import type { EventType } from '@/types/events';

export interface EventFormValues {
  name: string;
  type: EventType;
  unit: string;
  color: string;
}

const TYPES: { value: EventType; label: string; hint: string; example: string; icon: any }[] = [
  { value: 'boolean', label: 'Yes / No', hint: 'Did it happen today?', example: 'Exercised, Meditated', icon: ToggleLeftIcon },
  { value: 'number', label: 'Number', hint: 'How much or how many?', example: 'Hours slept, Glasses of water', icon: HashIcon },
  { value: 'string', label: 'Text', hint: 'A short note', example: 'Mood, What I ate', icon: TypeIcon },
];

interface EventFormProps {
  initial: EventFormValues;
  submitLabel: string;
  /** When the event already has answers its type is fixed, so old answers stay valid. */
  typeLocked?: boolean;
  onSubmit: (values: EventFormValues) => Promise<void>;
  onCancel: () => void;
  /** Extra content under the form, such as a delete section. */
  footer?: React.ReactNode;
}

/** The add and edit screens share this form, so both look and behave the same. */
export function EventForm({ initial, submitLabel, typeLocked, onSubmit, onCancel, footer }: EventFormProps) {
  const { c, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [values, setValues] = React.useState(initial);
  const [submitting, setSubmitting] = React.useState(false);
  const [touched, setTouched] = React.useState(false);
  // Colour grid fills the row: as many columns as fit at ~40px, then each swatch
  // grows so the row ends exactly at the right edge.
  const [gridW, setGridW] = React.useState(0);
  const GAP = 8;
  const cols = Math.max(4, Math.floor((gridW + GAP) / (40 + GAP)));
  const swatch = gridW ? (gridW - GAP * (cols - 1)) / cols : 38;
  React.useEffect(() => setValues(initial), [initial.name, initial.type, initial.unit, initial.color]);

  const set = <K extends keyof EventFormValues>(key: K, value: EventFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const nameMissing = values.name.trim() === '';
  // A colour from an older version stays available next to the new set.
  const known = EVENT_COLORS.some((x) => x === values.color.toLowerCase());
  const colors: string[] = known ? [...EVENT_COLORS] : [values.color, ...EVENT_COLORS];

  const submit = async () => {
    setTouched(true);
    if (nameMissing || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({ ...values, name: values.name.trim(), unit: values.unit.trim() });
    } finally {
      setSubmitting(false);
    }
  };

  const label = (text: string, note?: string) => (
    <View style={{ marginBottom: space.sm }}>
      <T variant="bodyStrong">{text}</T>
      {note ? (
        <T variant="caption" tone="faint">
          {note}
        </T>
      ) : null}
    </View>
  );

  const input = {
    height: 48,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
    paddingHorizontal: space.md,
    color: c.text,
    fontFamily: fontFamily.sans,
    fontSize: 16,
  } as const;

  return (
    <KeyboardAwareScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{
        padding: space.lg,
        paddingBottom: insets.bottom + 32,
        gap: space.xl,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}
      bottomOffset={20}>
      {/* Live preview: how the event will look on the day list. */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          padding: space.md,
          borderRadius: radius.surface,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: c.line,
        }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: radius.control,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: tint(values.color, isDark ? 0.28 : 0.16, isDark),
            marginRight: space.md,
          }}>
          <Icon as={TYPES.find((t) => t.value === values.type)!.icon} size={20} color={values.color} />
        </View>
        <View style={{ flex: 1 }}>
          <T variant="bodyStrong" numberOfLines={1} tone={nameMissing ? 'faint' : 'default'}>
            {nameMissing ? 'Event name' : values.name}
          </T>
          <T variant="caption" tone="faint">
            {TYPES.find((t) => t.value === values.type)!.label}
            {values.type === 'number' && values.unit.trim() ? ` · ${values.unit.trim()}` : ''}
          </T>
        </View>
      </View>

      <View>
        {label('Name')}
        <TextInput
          value={values.name}
          onChangeText={(t) => set('name', t)}
          onBlur={() => setTouched(true)}
          placeholder="e.g. Exercised, Hours slept, Mood"
          placeholderTextColor={c.textFaint}
          selectionColor={c.accent}
          autoFocus={initial.name === ''}
          maxLength={40}
          style={{ ...input, borderColor: touched && nameMissing ? c.negative : c.line }}
          accessibilityLabel="Event name"
        />
        {touched && nameMissing ? (
          <T variant="caption" tone="negative" style={{ marginTop: 6 }}>
            Give the event a name.
          </T>
        ) : null}
      </View>

      <View>
        {label('How do you answer it?', typeLocked ? 'Fixed, because it already has answers' : undefined)}
        <View style={{ gap: space.sm }}>
          {TYPES.map((t) => {
            const chosen = values.type === t.value;
            const disabled = typeLocked && !chosen;
            return (
              <Tap
                key={t.value}
                onPress={() => set('type', t.value)}
                disabled={disabled}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen, disabled }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  padding: space.md,
                  borderRadius: radius.surface,
                  backgroundColor: chosen ? c.accentSoft : c.surface,
                  borderWidth: chosen ? 2 : 1,
                  borderColor: chosen ? c.accent : c.line,
                }}>
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: radius.control,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: chosen ? c.accent : c.surfaceAlt,
                  }}>
                  <Icon as={t.icon} size={19} color={chosen ? c.accentText : c.textMuted} />
                </View>
                <View style={{ flex: 1 }}>
                  <T variant="bodyStrong">{t.label}</T>
                  <T variant="caption" tone="muted">
                    {t.hint}
                  </T>
                  <T variant="caption" tone="faint">
                    e.g. {t.example}
                  </T>
                </View>
                {chosen ? (
                  <Icon as={typeLocked ? LockIcon : CheckIcon} size={18} color={c.accent} />
                ) : null}
              </Tap>
            );
          })}
        </View>
      </View>

      {values.type === 'number' ? (
        <View>
          {label('Unit', 'optional')}
          <TextInput
            value={values.unit}
            onChangeText={(t) => set('unit', t)}
            placeholder="e.g. hours, glasses, km"
            placeholderTextColor={c.textFaint}
            selectionColor={c.accent}
            maxLength={20}
            style={input}
            accessibilityLabel="Unit"
          />
        </View>
      ) : null}

      <View>
        {label('Colour')}
        <View
          onLayout={(e) => setGridW(Math.floor(e.nativeEvent.layout.width))}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
          {colors.map((color) => {
            const chosen = values.color.toLowerCase() === color.toLowerCase();
            return (
              <Tap
                key={color}
                onPress={() => set('color', color)}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                accessibilityLabel={`Colour ${color}`}
                style={{
                  width: swatch,
                  height: swatch,
                  borderRadius: swatch / 2,
                  backgroundColor: color,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 3,
                  borderColor: chosen ? c.bg : color,
                  ...(chosen ? { outlineWidth: 2, outlineColor: color, outlineStyle: 'solid' } : null),
                  transform: [{ scale: chosen ? 0.92 : 1 }],
                }}>
                {chosen ? <Icon as={CheckIcon} size={18} color="#FFFFFF" /> : null}
              </Tap>
            );
          })}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Tap
          onPress={onCancel}
          accessibilityRole="button"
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
          onPress={submit}
          disabled={submitting}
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
            {submitting ? 'Saving…' : submitLabel}
          </T>
        </Tap>
      </View>

      {footer}
    </KeyboardAwareScrollView>
  );
}
