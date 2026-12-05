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

// A calm, cool neutral with one indigo accent. Event colours carry the data,
// so the chrome stays quiet and never competes with them.
const light: Palette = {
  bg: '#F5F6FA',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF0F5',
  line: '#E2E5EC',
  lineStrong: '#CBD0DB',
  text: '#121826',
  textMuted: '#566074',
  textFaint: '#8A92A3',
  accent: '#4F46E5',
  accentSoft: '#ECEBFD',
  accentText: '#FFFFFF',
  inverse: '#121826',
  inverseText: '#FFFFFF',
  positive: '#15803D',
  negative: '#DC2626',
  caution: '#B45309',
};

const dark: Palette = {
  bg: '#0B0E14',
  surface: '#141822',
  surfaceAlt: '#1C2130',
  line: '#252B3A',
  lineStrong: '#353C4F',
  text: '#ECEFF6',
  textMuted: '#A2AABB',
  textFaint: '#6C7488',
  accent: '#8B8CF8',
  accentSoft: '#1F2148',
  accentText: '#0B0E14',
  inverse: '#ECEFF6',
  inverseText: '#0B0E14',
  positive: '#4ADE80',
  negative: '#F87171',
  caution: '#FBBF24',
};

/**
 * Event colours: twelve clearly different hues that read well on both themes.
 * No near-duplicates, so two events never look alike.
 */
export const EVENT_COLORS = [
  '#4F46E5', // indigo
  '#2563EB', // blue
  '#0891B2', // cyan
  '#0D9488', // teal
  '#16A34A', // green
  '#65A30D', // lime
  '#CA8A04', // amber
  '#EA580C', // orange
  '#DC2626', // red
  '#DB2777', // pink
  '#9333EA', // purple
  '#64748B', // slate
] as const;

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
