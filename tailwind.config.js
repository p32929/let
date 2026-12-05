const { hairlineWidth } = require('nativewind/theme');

const colors = {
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
