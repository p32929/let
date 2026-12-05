/**
 * Theme colors for light and dark modes
 * Used for inline styles when Tailwind dark mode doesn't work properly on React Native
 */

export const colors = {
  light: {
    background: '#F5F6FA',
    foreground: '#121826',
    card: '#FFFFFF',
    cardForeground: '#121826',
    popover: '#FFFFFF',
    popoverForeground: '#121826',
    primary: '#4F46E5',
    primaryForeground: '#FFFFFF',
    secondary: '#EEF0F5',
    secondaryForeground: '#121826',
    muted: '#EEF0F5',
    mutedForeground: '#566074',
    accent: '#ECEBFD',
    accentForeground: '#121826',
    destructive: '#DC2626',
    destructiveForeground: '#FFFFFF',
    border: '#E2E5EC',
    input: '#E2E5EC',
    ring: '#4F46E5',
  },
  dark: {
    background: '#0B0E14',
    foreground: '#ECEFF6',
    card: '#141822',
    cardForeground: '#ECEFF6',
    popover: '#141822',
    popoverForeground: '#ECEFF6',
    primary: '#8B8CF8',
    primaryForeground: '#0B0E14',
    secondary: '#1C2130',
    secondaryForeground: '#ECEFF6',
    muted: '#1C2130',
    mutedForeground: '#A2AABB',
    accent: '#1F2148',
    accentForeground: '#ECEFF6',
    destructive: '#F87171',
    destructiveForeground: '#0B0E14',
    border: '#252B3A',
    input: '#252B3A',
    ring: '#8B8CF8',
  },
};

export type ColorScheme = 'light' | 'dark';

/**
 * Get color value based on current theme
 */
export function getThemeColor(colorName: keyof typeof colors.light, scheme: ColorScheme = 'light'): string {
  return colors[scheme][colorName];
}

/**
 * Get theme-aware class name for NativeWind
 * On web this uses dark: variant, on native it returns empty string (use inline styles instead)
 */
export function cn(...classes: (string | undefined | false)[]): string {
  return classes.filter(Boolean).join(' ');
}
