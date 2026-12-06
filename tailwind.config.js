const { hairlineWidth } = require('nativewind/theme');

const colors = {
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

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: ({ colors: defaultColors }) => ({
        ...defaultColors,
        border: colors.light.border,
        input: colors.light.input,
        ring: colors.light.ring,
        background: colors.light.background,
        foreground: colors.light.foreground,
        primary: {
          DEFAULT: colors.light.primary,
          foreground: colors.light.primaryForeground,
        },
        secondary: {
          DEFAULT: colors.light.secondary,
          foreground: colors.light.secondaryForeground,
        },
        destructive: {
          DEFAULT: colors.light.destructive,
          foreground: colors.light.destructiveForeground,
        },
        muted: {
          DEFAULT: colors.light.muted,
          foreground: colors.light.mutedForeground,
        },
        accent: {
          DEFAULT: colors.light.accent,
          foreground: colors.light.accentForeground,
        },
        popover: {
          DEFAULT: colors.light.popover,
          foreground: colors.light.popoverForeground,
        },
        card: {
          DEFAULT: colors.light.card,
          foreground: colors.light.cardForeground,
        },
      }),
      borderRadius: {
        lg: '8px',
        md: '6px',
        sm: '4px',
      },
      borderWidth: {
        hairline: hairlineWidth(),
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  future: {
    hoverOnlyWhenSupported: true,
  },
  plugins: [
    require('tailwindcss-animate'),
    function ({ addUtilities, e }) {
      // Add dark mode utilities for each color
      const darkModeUtils = {};
      Object.keys(colors.dark).forEach((colorKey) => {
        const className = colorKey.replace(/([A-Z])/g, '-$1').toLowerCase();

        // Background colors
        if (colorKey.includes('background') || colorKey === 'card' || colorKey === 'popover' || colorKey === 'muted' || colorKey === 'accent' || colorKey === 'secondary' || colorKey === 'destructive') {
          darkModeUtils[`.dark .bg-${className}`] = {
            backgroundColor: colors.dark[colorKey],
          };
        }

        // Text colors
        if (colorKey.includes('foreground') || colorKey === 'primary') {
          darkModeUtils[`.dark .text-${className}`] = {
            color: colors.dark[colorKey],
          };
        }

        // Border colors
        if (colorKey === 'border' || colorKey === 'input') {
          darkModeUtils[`.dark .border-${className}`] = {
            borderColor: colors.dark[colorKey],
          };
        }
      });

      addUtilities(darkModeUtils);
    },
  ],
};
