import * as React from 'react';
import { View, Pressable, type ViewStyle, type StyleProp, type PressableProps } from 'react-native';
import { Text as RNText } from 'react-native';
import { useTheme, radius, space, type, fontFamily, type Palette } from './tokens';

/**
 * Typed text. Every string in the redesigned screens goes through this so the
 * type scale cannot drift, and so colour is always a token rather than a
 * hardcoded hex repeated across files.
 */
export function T({
  variant = 'body',
  tone = 'default',
  mono = false,
  style,
  children,
  numberOfLines,
  uppercase = false,
}: {
  variant?: keyof typeof type;
  tone?: 'default' | 'muted' | 'faint' | 'accent' | 'positive' | 'negative' | 'caution' | 'inverse';
  mono?: boolean;
  style?: StyleProp<any>;
  children: React.ReactNode;
  numberOfLines?: number;
  uppercase?: boolean;
}) {
  const { c } = useTheme();
  const toneColor: Record<string, string> = {
    default: c.text,
    muted: c.textMuted,
    faint: c.textFaint,
    accent: c.accent,
    positive: c.positive,
    negative: c.negative,
    caution: c.caution,
    inverse: c.inverseText,
  };
  return (
    <RNText
      numberOfLines={numberOfLines}
      style={[
        type[variant] as any,
        {
          color: toneColor[tone],
          fontFamily: mono ? fontFamily.mono : fontFamily.sans,
          ...(uppercase ? { textTransform: 'uppercase' as const } : null),
        },
        style,
      ]}>
      {children}
    </RNText>
  );
}

/** A raised surface. Used only where grouping genuinely needs an edge. */
export function Surface({
  children,
  style,
  padded = true,
  accentEdge,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  /** Draws a 3px data-coloured spine on the leading edge. */
  accentEdge?: string;
}) {
  const { c } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderRadius: radius.surface,
          borderWidth: 1,
          borderColor: c.line,
          overflow: 'hidden',
        },
        accentEdge ? { borderLeftWidth: 3, borderLeftColor: accentEdge } : null,
        padded ? { padding: space.lg } : null,
        style,
      ]}>
      {children}
    </View>
  );
}

/** Hairline divider. Replaces the urge to wrap every row in its own card. */
export function Rule({ inset = 0 }: { inset?: number }) {
  const { c } = useTheme();
  return <View style={{ height: 1, backgroundColor: c.line, marginLeft: inset }} />;
}

/**
 * Pressable with a physical press response. Every interactive element in the
 * redesign uses this so touch feedback is consistent instead of some rows
 * reacting and others sitting dead.
 */
export function Tap({
  children,
  style,
  disabled,
  onPressIn,
  onPressOut,
  ...rest
}: PressableProps & { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  // A plain style array, not a style function: NativeWind on Android drops style functions.
  const [pressed, setPressed] = React.useState(false);
  return (
    <Pressable
      disabled={disabled}
      onPressIn={(e) => {
        setPressed(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        onPressOut?.(e);
      }}
      style={[
        style as any,
        pressed && !disabled ? { opacity: 0.62, transform: [{ scale: 0.985 }] } : null,
        disabled ? { opacity: 0.4 } : null,
      ]}
      {...rest}>
      {children}
    </Pressable>
  );
}

/** Small token label. Rationed: used for evidence tiers and nothing else. */
export function Chip({ label, color, fill }: { label: string; color: string; fill?: string }) {
  return (
    <View
      style={{
        paddingHorizontal: space.sm,
        paddingVertical: 3,
        borderRadius: radius.pill,
        backgroundColor: fill ?? 'transparent',
        borderWidth: fill ? 0 : 1,
        borderColor: color,
        alignSelf: 'flex-start',
      }}>
      <RNText
        style={{
          ...(type.micro as any),
          color,
          fontFamily: fontFamily.sans,
          textTransform: 'uppercase',
        }}>
        {label}
      </RNText>
    </View>
  );
}

/** Section header. One per section, no eyebrow above it. */
export function SectionHeader({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={{ marginBottom: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T variant="title">{title}</T>
        {right}
      </View>
      {sub ? (
        <T variant="caption" tone="muted" style={{ marginTop: space.xs, maxWidth: 560 }}>
          {sub}
        </T>
      ) : null}
    </View>
  );
}

/** Empty state. Composed, says how to fill itself. */
export function Empty({ title, body }: { title: string; body: string }) {
  const { c } = useTheme();
  return (
    <View
      style={{
        paddingVertical: space.xxl,
        paddingHorizontal: space.lg,
        alignItems: 'center',
        borderRadius: radius.surface,
        borderWidth: 1,
        borderColor: c.line,
        borderStyle: 'dashed',
      }}>
      <T variant="heading" style={{ textAlign: 'center' }}>
        {title}
      </T>
      <T
        variant="caption"
        tone="muted"
        style={{ textAlign: 'center', marginTop: space.sm, maxWidth: 320 }}>
        {body}
      </T>
    </View>
  );
}

export { useTheme, radius, space, type, fontFamily };
export type { Palette };
