import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          primary: 'var(--color-brand-primary)',
          accent: 'var(--color-brand-accent)',
          danger: 'var(--color-brand-danger)',
          success: 'var(--color-brand-success)',
        },
        surface: {
          bg: 'var(--color-bg)',
          DEFAULT: 'var(--color-surface)',
          alt: 'var(--color-surface-alt)',
          text: 'var(--color-text)',
          muted: 'var(--color-muted)',
          border: 'var(--color-border)',
        },
      },
      fontFamily: {
        display: ["'Roboto Slab'", 'serif'],
        body: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
