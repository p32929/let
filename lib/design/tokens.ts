import { Platform } from 'react-native';
import { useColorScheme } from 'nativewind';

/**
 * The design system.
 *
 * Three locks, applied everywhere:
 *   1. ONE accent (ember). Event colours are data colours, a separate role,
 *      the way chart series are. The accent never competes with them.
 *   2. ONE radius scale. Surfaces 16, controls 12, pills full. No exceptions.
 *   3. ONE theme at a time. No section inverts mid-screen.
 *
 * No pure black and no pure white: both flatten depth on OLED and on paper.
 * Elevation is expressed with surface tints and hairlines rather than shadows,
 * which render badly on Android and cost a layer on every scroll frame.
 */

export const radius = {
  /** Cards, sheets, any surface holding content. */
  surface: 16,
  /** Buttons, inputs, segmented controls. */
  control: 12,
  /** Chips and anything that reads as a token. */
  pill: 999,
  /** Inline markers, bars, swatches. */
  tight: 6,
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  /** Gap between major sections on a scroll surface. */
  section: 28,
} as const;

/** Numbers are set in mono so columns of figures line up and read as data. */
export const fontFamily = {
  sans: Platform.select({ ios: 'System', android: 'sans-serif', default: 'system-ui' }),
  mono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
  }),
} as const;

export const type = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -0.8 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.5 },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 19, fontWeight: '400' },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: '600', letterSpacing: 0.6 },
} as const;

export interface Palette {
  /** Page background. */
  bg: string;
  /** Raised surface sitting on bg. */
  surface: string;
  /** Surface one step further up, for nested blocks. */
  surfaceAlt: string;
  /** Hairline. */
  line: string;
  /** Stronger hairline for emphasis. */
  lineStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  /** The single accent. */
  accent: string;
  accentSoft: string;
  accentText: string;
  /** Inverted fill for primary actions. */
  inverse: string;
  inverseText: string;
  positive: string;
  negative: string;
  caution: string;
}

const light: Palette = {
  bg: '#FBFAF8',
  surface: '#FFFFFF',
  surfaceAlt: '#F4F2EE',
  line: '#E6E2DB',
  lineStrong: '#D3CEC4',
  text: '#15130F',
  textMuted: '#6B655C',
  textFaint: '#9A9289',
  accent: '#C2410C',
  accentSoft: '#FDEDE4',
  accentText: '#FFFFFF',
  inverse: '#15130F',
  inverseText: '#FBFAF8',
  positive: '#15803D',
  negative: '#B91C1C',
  caution: '#B45309',
};

const dark: Palette = {
  bg: '#0C0C0D',
  surface: '#141415',
  surfaceAlt: '#1D1D1F',
  line: '#2A2A2C',
  lineStrong: '#3A3A3D',
  text: '#F2F0ED',
  textMuted: '#9D978E',
  textFaint: '#6E6962',
  accent: '#F97316',
  accentSoft: '#2A1709',
  accentText: '#15130F',
  inverse: '#F2F0ED',
  inverseText: '#15130F',
  positive: '#4ADE80',
  negative: '#F87171',
  caution: '#FBBF24',
};

export const palettes = { light, dark };

export function useTheme() {
  const { colorScheme } = useColorScheme();
  const isDark = colorScheme === 'dark';
  return { c: isDark ? dark : light, isDark };
}

/**
 * Mixes a colour toward a background at a given strength. Used to tint a
 * user-chosen event colour into a surface without hardcoding per-event
 * variants or relying on opacity, which stacks unpredictably.
 */
export function tint(hex: string, amount: number, isDark: boolean): string {
  const base = isDark ? 12 : 255;
  const m = hex.replace('#', '');
  const full =
    m.length === 3
      ? m
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : m;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const mix = (v: number) => Math.round(v * amount + base * (1 - amount));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}
