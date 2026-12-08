/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}'],
  darkMode: 'class',
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      // Every color follows the active theme: values come from CSS variables
      // set by theme/ThemeRoot.tsx from theme/themes.ts. Add new colors there.
      colors: {
        background: 'rgb(var(--color-background) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        surfaceAlt: 'rgb(var(--color-surfaceAlt) / <alpha-value>)',
        tabBar: 'rgb(var(--color-tabBar) / <alpha-value>)',
        border: 'rgb(var(--color-border) / <alpha-value>)',
        primary: 'rgb(var(--color-primary) / <alpha-value>)',
        primaryText: 'rgb(var(--color-primaryText) / <alpha-value>)',
        primaryDark: 'rgb(var(--color-primaryDark) / <alpha-value>)',
        onPrimary: 'rgb(var(--color-onPrimary) / <alpha-value>)',
        accent: 'rgb(var(--color-accent) / <alpha-value>)',
        onAccent: 'rgb(var(--color-onAccent) / <alpha-value>)',
        link: 'rgb(var(--color-link) / <alpha-value>)',
        textPrimary: 'rgb(var(--color-textPrimary) / <alpha-value>)',
        textSecondary: 'rgb(var(--color-textSecondary) / <alpha-value>)',
        textMuted: 'rgb(var(--color-textMuted) / <alpha-value>)',
        danger: 'rgb(var(--color-danger) / <alpha-value>)',
        success: 'rgb(var(--color-success) / <alpha-value>)',
        warning: 'rgb(var(--color-warning) / <alpha-value>)',
        weightLight: 'rgb(var(--color-weightLight) / <alpha-value>)',
        weightMedium: 'rgb(var(--color-weightMedium) / <alpha-value>)',
        weightHeavy: 'rgb(var(--color-weightHeavy) / <alpha-value>)',
      },
    },
  },
  plugins: [],
};
