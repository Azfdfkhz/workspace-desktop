// Shared helpers: static server for a dist/ folder, Chromium launch with the Tauri mock, small utilities.
import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml' };
export const MOCK = readFileSync(join(here, 'mock-tauri.js'), 'utf8');

export function serve(dist) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x'); let f = join(dist, decodeURIComponent(u.pathname));
      if (!existsSync(f) || statSync(f).isDirectory()) f = join(dist, 'index.html');
      res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
    }).listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() }));
  });
}

export async function launch() {
  return chromium.launch({ executablePath: process.env.CHROME_BIN || findChrome(), args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'] });
}
function findChrome() {
  const base = '/opt/pw-browsers';
  for (const d of ['chromium-1243/chrome-linux/chrome', 'chromium-1243/chrome-linux64/chrome', 'chromium_headless_shell-1243/chrome-linux/headless_shell']) if (existsSync(join(base, d))) return join(base, d);
  throw new Error('Set CHROME_BIN to a Chromium executable');
}

/** Open a page with the Tauri mock + scenario. `scn` is plain JSON. */
export async function openPage(browser, base, path, scn = {}, viewport = { width: 1040, height: 720 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: scn.theme === 'dark' ? 'dark' : 'light' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(`window.__SCN__=${JSON.stringify(scn)};`);
  await page.addInitScript(MOCK);
  await page.goto(base + path, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  return { page, ctx, errors, calls: () => page.evaluate(() => window.__CALLS__) };
}
export const ensure = (d) => mkdirSync(d, { recursive: true });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
