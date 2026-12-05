import type { Config } from 'tailwindcss';

// Mirrors team-workspace/tailwind.config.ts name-for-name: every color reads a CSS variable from
// src/design/tokens.css ("R G B" triples), so `bg-primary-soft`, `text-muted`, `border-line`, `bg-surface/95` …
// mean exactly what they mean on the website — in light AND dark.
const w = (nama: string) => `rgb(var(--${nama}) / <alpha-value>)`;

export default {
  content: ['./index.html', './bubble.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: w('canvas'), surface: w('surface'), sunken: w('sunken'),
        ink: w('ink'), muted: w('muted'), line: w('line'), 'line-strong': w('line-strong'),
        primary: w('primary'), 'primary-deep': w('primary-deep'), 'primary-dark': w('primary-dark'), 'primary-soft': w('primary-soft'),
        forest: w('forest'), 'hero-a': w('hero-a'), 'hero-b': w('hero-b'),
        info: w('info'), 'info-soft': w('info-soft'), faint: w('faint'), peach: w('peach'), 'peach-ink': w('peach-ink'),
        'primary-hover': w('primary-hover'), 'primary-press': w('primary-press'), 'primary-light': w('primary-light'), 'on-primary': w('on-primary'),
        ok: w('ok'), warn: w('warn'), bad: w('bad'), 'ok-soft': w('ok-soft'), 'warn-soft': w('warn-soft'), 'bad-soft': w('bad-soft'), 'bad-line': w('bad-line'),
        'neutral-soft': w('neutral-soft'), skeleton: w('skeleton'),
        blue: w('blue'), 'blue-soft': w('blue-soft'), purple: w('purple'), 'purple-soft': w('purple-soft'), indigo: w('indigo'), 'indigo-soft': w('indigo-soft'),
      },
      fontFamily: { sans: ['Poppins', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Ubuntu', 'Cantarell', 'sans-serif'] },
      boxShadow: { card: 'var(--shadow-card)', float: 'var(--shadow-float)' },
    },
  },
  plugins: [],
} satisfies Config;
