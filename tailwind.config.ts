import type { Config } from 'tailwindcss';
// Tokens mirror the Workspace Web palette so the desktop app feels like the same product (PRD 7.4).
export default {
  content: ['./index.html', './bubble.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: { extend: { colors: {
    primary: 'rgb(var(--c-primary) / <alpha-value>)', 'primary-light': 'rgb(var(--c-primary-light) / <alpha-value>)',
    canvas: 'rgb(var(--c-canvas) / <alpha-value>)', surface: 'rgb(var(--c-surface) / <alpha-value>)',
    ink: 'rgb(var(--c-ink) / <alpha-value>)', muted: 'rgb(var(--c-muted) / <alpha-value>)', line: 'rgb(var(--c-line) / <alpha-value>)',
    ok: '#4f8a70', warn: '#b98545', bad: '#bd665c' },
    fontFamily: { sans: ['system-ui', '"Segoe UI"', 'Ubuntu', 'Cantarell', 'sans-serif'] } } },
  plugins: [],
} satisfies Config;
