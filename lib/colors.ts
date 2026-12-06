/**
 * Theme colors for light and dark modes
 * Used for inline styles when Tailwind dark mode doesn't work properly on React Native
 */

export const colors = {
  light: {
    background: '#FFF8F4',
    foreground: '#221A10',
    card: '#FFFFFF',
    cardForeground: '#221A10',
    popover: '#FFFFFF',
    popoverForeground: '#221A10',
    primary: '#665395',
    primaryForeground: '#FFFFFF',
    secondary: '#F6E6D5',
    secondaryForeground: '#221A10',
    muted: '#F6E6D5',
    mutedForeground: '#534432',
    accent: '#E9DDFF',
    accentForeground: '#221A10',
    destructive: '#BA1A1A',
    destructiveForeground: '#FFFFFF',
    border: '#F3E5D6',
    input: '#F3E5D6',
    ring: '#665395',
  },
  dark: {
    background: '#191209',
    foreground: '#F0E0CF',
    card: '#261E14',
    cardForeground: '#F0E0CF',
    popover: '#261E14',
    popoverForeground: '#F0E0CF',
    primary: '#D0BCFF',
    primaryForeground: '#191209',
    secondary: '#3C3328',
    secondaryForeground: '#F0E0CF',
    muted: '#3C3328',
    mutedForeground: '#D8C3AB',
    accent: '#4E3B7C',
    accentForeground: '#F0E0CF',
    destructive: '#FFB4AB',
    destructiveForeground: '#191209',
    border: '#31291E',
    input: '#31291E',
    ring: '#D0BCFF',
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
