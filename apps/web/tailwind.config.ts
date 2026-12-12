import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './hooks/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { display: ['Syne', 'sans-serif'], sans: ['DM Sans', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
