/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}'],
  darkMode: 'class',
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        background: '#0D0D0D',    // near black
        surface: '#1A1A1A',       // dark grey
        surfaceAlt: '#262626',    // medium grey
        primary: '#06B6D4',       // cyan-500
        primaryDark: '#0891B2',   // cyan-600
        accent: '#2DD4BF',        // teal-400
        textPrimary: '#F5F5F5',   // near white
        textSecondary: '#A3A3A3', // neutral-400
        textMuted: '#737373',     // neutral-500
        danger: '#EF4444',        // red-500
        success: '#10B981',       // emerald-500
        border: '#2A2A2A',        // dark border
      },
    },
  },
  plugins: [],
};
