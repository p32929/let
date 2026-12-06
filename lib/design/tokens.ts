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
  /** Cards, sheets, any surface holding content. Material 3 Expressive large shape. */
  surface: 24,
  /** Buttons, inputs, segmented controls. */
  control: 18,
  /** Chips and anything that reads as a token. */
  pill: 999,
  /** Inline markers, bars, swatches. */
  tight: 8,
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
  /** Page background (M3 surface). */
  bg: string;
  /** Cards sitting on bg. */
  surface: string;
  /** Nested blocks, tracks, idle controls (M3 surfaceContainerHigh). */
  surfaceAlt: string;
  /** Soft edge, close to the card colour so cards read as tonal, not outlined. */
  line: string;
  /** Visible edge (M3 outlineVariant). */
  lineStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  /** M3 primary and its container. */
  accent: string;
  accentSoft: string;
  accentText: string;
  /** Text on accentSoft. */
  accentOnSoft: string;
  /** M3 secondary and tertiary containers, for colourful highlights. */
  secondarySoft: string;
  onSecondarySoft: string;
  tertiary: string;
  tertiarySoft: string;
  onTertiarySoft: string;
  inverse: string;
  inverseText: string;
  positive: string;
  negative: string;
  caution: string;
}

// Material 3 Expressive scheme (material-color-utilities SchemeExpressive,
// seed #FF8F00): violet primary, olive secondary, amber tertiary, warm neutrals.
const light: Palette = {
  bg: '#FFF8F4',
  surface: '#FFFFFF',
  surfaceAlt: '#F6E6D5',
  line: '#F3E5D6',
  lineStrong: '#D8C3AB',
  text: '#221A10',
  textMuted: '#534432',
  textFaint: '#85745F',
  accent: '#665395',
  accentSoft: '#E9DDFF',
  accentText: '#FFFFFF',
  accentOnSoft: '#4E3B7C',
  secondarySoft: '#EDE4AA',
  onSecondarySoft: '#4D481C',
  tertiary: '#79591B',
  tertiarySoft: '#FFDEAB',
  onTertiarySoft: '#5F4102',
  inverse: '#382F24',
  inverseText: '#FEEEDD',
  positive: '#2E7D32',
  negative: '#BA1A1A',
  caution: '#79591B',
};

const dark: Palette = {
  bg: '#191209',
  surface: '#261E14',
  surfaceAlt: '#3C3328',
  line: '#31291E',
  lineStrong: '#534432',
  text: '#F0E0CF',
  textMuted: '#D8C3AB',
  textFaint: '#A08E78',
  accent: '#D0BCFF',
  accentSoft: '#4E3B7C',
  accentText: '#372464',
  accentOnSoft: '#E9DDFF',
  secondarySoft: '#4D481C',
  onSecondarySoft: '#EDE4AA',
  tertiary: '#ECC078',
  tertiarySoft: '#5F4102',
  onTertiarySoft: '#FFDEAB',
  inverse: '#F0E0CF',
  inverseText: '#382F24',
  positive: '#81C995',
  negative: '#FFB4AB',
  caution: '#ECC078',
};

/**
 * Event colours: the full set from v1.1 (11 hue families, 4 shades each),
 * so every event can have its own colour.
 */
export const EVENT_COLORS = [
  '#ef4444', '#dc2626', '#b91c1c', '#991b1b',
  '#f97316', '#ea580c', '#c2410c', '#9a3412',
  '#f59e0b', '#eab308', '#ca8a04', '#a16207',
  '#84cc16', '#65a30d', '#22c55e', '#16a34a',
  '#10b981', '#059669', '#14b8a6', '#0d9488',
  '#06b6d4', '#0891b2', '#0ea5e9', '#0284c7',
  '#3b82f6', '#2563eb', '#1d4ed8', '#1e40af',
  '#6366f1', '#4f46e5', '#8b5cf6', '#7c3aed',
  '#a855f7', '#9333ea', '#d946ef', '#c026d3',
  '#ec4899', '#db2777', '#f43f5e', '#e11d48',
  '#71717a', '#52525b', '#3f3f46', '#27272a',
] as const;

/** Default picks for new events: one bright shade per family, so new events differ. */
export const EVENT_COLOR_DEFAULTS = [
  '#3b82f6', '#22c55e', '#f97316', '#a855f7', '#ec4899', '#06b6d4',
  '#eab308', '#ef4444', '#14b8a6', '#6366f1', '#84cc16', '#d946ef',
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
  const base = isDark ? 25 : 255;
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
