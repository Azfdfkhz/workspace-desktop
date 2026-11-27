import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Two entry points on purpose (RAM): bubble.html is vanilla TS (no React) and always alive;
// index.html (React panel) lives in a window that Rust creates on demand and destroys on close.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    target: 'es2021',
    minify: 'esbuild',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: { input: { index: resolve(__dirname, 'index.html'), bubble: resolve(__dirname, 'bubble.html') } },
  },
});
