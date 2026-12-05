// Usage: node consistency.mjs <dist-dir> <website globals.css>
// 1) Computed-style checks in the running UI vs. the website's own token values (light + dark).
// 2) Leftover-legacy-color scan of the built CSS.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { serve, launch, openPage, sleep } from './lib.mjs';
const [dist, webCss] = process.argv.slice(2);
const css = readFileSync(webCss, 'utf8');
const block = (re) => { const m = re.exec(css); const map = {}; for (const t of m[1].matchAll(/--([\w-]+):\s*(\d+) (\d+) (\d+);/g)) map[t[1]] = `rgb(${t[2]}, ${t[3]}, ${t[4]})`; return map; };
const TOK = { light: block(/^:root \{([\s\S]*?)^\}/m), dark: block(/^:root\[data-theme='dark'\] \{([\s\S]*?)^\}/m) };
const srv = await serve(dist); const browser = await launch();
let pass = 0, fail = 0; const rows = [];
const expect = (theme, what, got, want) => { const ok = got === want; ok ? pass++ : fail++; rows.push(`${ok ? '✓' : '✗'} [${theme}] ${what}: ${got}${ok ? '' : `  (website: ${want})`}`); };

for (const theme of ['light', 'dark']) {
  const T = TOK[theme];
  const o = await openPage(browser, srv.url, '/index.html', { theme, phase: 'ready' }, { width: 1280, height: 800 }); await sleep(500);
  const cs = (sel, prop) => o.page.evaluate(([s, p]) => { const e = document.querySelector(s); return e ? getComputedStyle(e).getPropertyValue(p) : 'MISSING ' + s; }, [sel, prop]);
  expect(theme, 'app canvas = --canvas', await cs('.app-shell', 'background-color'), T.canvas);
  expect(theme, 'sidebar card = --surface', await cs('.app-sidebar', 'background-color'), T.surface);
  expect(theme, 'sidebar radius = 28px (website rounded-[28px])', await cs('.app-sidebar', 'border-top-left-radius'), '28px');
  expect(theme, 'active nav bg = --primary-soft', await cs('.nav-link[aria-current="page"]', 'background-color'), T['primary-soft']);
  expect(theme, 'active nav text = --primary-dark', await cs('.nav-link[aria-current="page"]', 'color'), T['primary-dark']);
  expect(theme, 'body text = --ink', await cs('body', 'color'), T.ink);
  const ff = await cs('body', 'font-family'); expect(theme, 'body font starts with Poppins', ff.split(',')[0].replace(/["']/g, '').trim(), 'Poppins');
  const loaded = await o.page.evaluate(() => ['400', '500', '600', '700'].map((w) => document.fonts.check(`${w} 14px Poppins`)));
  expect(theme, 'Poppins 400/500/600/700 loaded from bundle', JSON.stringify(loaded), '[true,true,true,true]');
  expect(theme, 'primary CTA bg = --primary-deep', await cs('.topbar > button.bg-primary-deep, .topbar button[aria-label="Buat tugas"]', 'background-color'), T['primary-deep']);
  expect(theme, 'brand mark bg = --primary', await cs('.app-sidebar span.bg-primary', 'background-color'), T.primary);
  expect(theme, 'topbar bar = --surface, radius 14px', `${await cs('.topbar-bar', 'background-color')} / ${await cs('.topbar-bar', 'border-top-left-radius')}`, `${T.surface} / 14px`);
  // status badges on the Tugas screen: same bg/text as website STATUS classes
  await o.page.getByRole('button', { name: /Tugas/ }).first().click(); await sleep(400);
  const badge = (txt) => o.page.evaluate((t) => { const e = [...document.querySelectorAll('.badge')].find((x) => x.textContent.trim() === t); if (!e) return null; const s = getComputedStyle(e); return [s.backgroundColor, s.color]; }, txt);
  const WANT = { 'Revisi': ['bad-soft', 'bad'], 'Dikerjakan': ['primary-light', 'primary'], 'Direview': ['warn-soft', 'warn'], 'To do': ['neutral-soft', 'ink'], 'Belum mulai': ['neutral-soft', 'muted'] };
  for (const [txt, [bg, fg]] of Object.entries(WANT)) { const g = await badge(txt); expect(theme, `badge "${txt}" bg/text = ${bg}/${fg}`, g ? g.join(' | ') : 'not rendered', `${T[bg]} | ${T[fg]}`); }
  await o.ctx.close();
  // island + bubble use the same tokens
  const i = await openPage(browser, srv.url, '/bubble.html', { theme, phase: 'ready', island: { display_mode: 'bubble' } }, { width: 300, height: 300 });
  await i.page.evaluate(() => window.__emit('bubble-state', window.__BUBBLE_STATE())); await sleep(400);
  const ic = (sel, prop) => i.page.evaluate(([s, p]) => { const e = document.querySelector(s); return e ? getComputedStyle(e).getPropertyValue(p) : 'MISSING'; }, [sel, prop]);
  expect(theme, 'bubble orb bg = ' + (theme === 'light' ? '--primary-deep' : '--primary'), await ic('.orb', 'background-color'), theme === 'light' ? T['primary-deep'] : T.primary);
  expect(theme, 'island/bubble font = Poppins', (await ic('#bubble', 'font-family')).split(',')[0].replace(/["']/g, '').trim(), 'Poppins');
  await i.ctx.close();
}
// legacy scan: colors that only existed in the OLD Desktop palettes
const legacy = ['#EAE7DC', '#B6CEA6', '#EBE8DE', '#2C3528', '234 231 220', '182 206 166', '#0F9B6A', '#2F8F5B', '#121815', '#1B2420', '#4FAE7B', '#59c08a', '#6d8cf5', /['"]Inter['"]/, '--c-', '--au-', 'Sage Organic'];
const assets = join(dist, 'assets'); let hits = [];
for (const f of readdirSync(assets).filter((f) => /\.(css|js)$/.test(f))) { const txt = readFileSync(join(assets, f), 'utf8'); for (const l of legacy) if (l instanceof RegExp ? l.test(txt) : txt.toLowerCase().includes(l.toLowerCase())) hits.push(`${f}: ${l}`); }
if (hits.length) { fail++; rows.push('✗ legacy palette strings still in build: ' + hits.join('; ')); } else { pass++; rows.push(`✓ no legacy palette/typeface strings in built JS/CSS (${legacy.length} patterns scanned)`); }
console.log(rows.join('\n')); console.log(`\n${pass} passed, ${fail} failed`);
await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
