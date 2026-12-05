// Usage: node shots.mjs <dist-dir> <out-dir>
// Captures every main-window screen and every island/bubble state, light + dark, from a built dist/ with mocked Tauri IPC.
import { join } from 'node:path';
import { serve, launch, openPage, ensure, sleep } from './lib.mjs';

const [dist, out] = process.argv.slice(2);
ensure(out);
const srv = await serve(dist); const browser = await launch();
const log = []; const shot = async (page, name) => { await page.screenshot({ path: join(out, `${name}.png`) }); log.push(name); };
const rx = (s) => new RegExp(s, 'i');
const click = (page, role, name, opts = {}) => page.getByRole(role, { name: rx(name), ...opts }).first().click();

for (const theme of ['light', 'dark']) {
  // ── auth windows (fixed 760 wide) ─────────────────────────────────────
  const auth = async (name, scn, steps) => {
    const o = await openPage(browser, srv.url, '/index.html', { theme, ...scn }, { width: 760, height: 560 });
    await o.page.addStyleTag({ content: 'html.auth-mode, html.auth-mode body, html.auth-mode #root { background: #8a9490 !important; }' });
    if (steps) await steps(o.page); await sleep(150); await shot(o.page, `${theme}-${name}`); await o.ctx.close();
  };
  await auth('auth-lock', { phase: 'locked' });
  await auth('auth-lock-wrong', { phase: 'locked' }, async (p) => { await p.locator('input[aria-label="PIN"]').fill('111111'); await p.keyboard.press('Enter'); await sleep(200); });
  await auth('auth-lock-lockout', { phase: 'locked', lockout: 125 });
  await auth('auth-login-otp', { phase: 'login' });
  await auth('auth-login-password', { phase: 'login' }, async (p) => { await click(p, 'tab', 'Password'); });
  await auth('auth-setup-welcome', { phase: 'setup' });
  await auth('auth-setup-pin', { phase: 'setup' }, async (p) => { await click(p, 'button', 'Mulai'); await p.locator('#url').fill('https://workspace.studio.id'); await click(p, 'button', 'Periksa'); await sleep(200); });
  await auth('auth-picker', { phase: 'login', picker: true }, async (p) => { await click(p, 'tab', 'Password'); await p.locator('#em2').fill('rina@studio.id'); await p.locator('#pw3').fill('x'); await click(p, 'button', '^Masuk$'); await sleep(300); });

  // ── main dock window ──────────────────────────────────────────────────
  const dock = async (name, scn, steps, vp = { width: 1040, height: 720 }) => {
    const o = await openPage(browser, srv.url, '/index.html', { theme, phase: 'ready', ...scn }, vp);
    await sleep(250); if (steps) await steps(o.page); await sleep(250); await shot(o.page, `${theme}-${name}`); await o.ctx.close();
  };
  const nav = (p, re) => click(p, 'button', re);
  await dock('home', {});
  await dock('home-member', { role: 'member' });
  await dock('home-wide', {}, null, { width: 1360, height: 800 });
  await dock('home-narrow', {}, null, { width: 700, height: 640 });
  await dock('home-min', {}, null, { width: 480, height: 560 });
  await dock('tasks', {}, (p) => nav(p, 'Task|Tugas'));
  await dock('task-detail-revision', {}, async (p) => { await nav(p, 'Task|Tugas'); await p.getByText('Revisi poster kampanye Ramadan').first().click(); await sleep(250); });
  await dock('task-detail-review', {}, async (p) => { await nav(p, 'Task|Tugas'); await p.getByText('Review desain landing page').first().click(); await sleep(250); });
  await dock('task-create', {}, async (p) => { await click(p, 'button', 'Buat Task|Buat tugas|Baru'); await sleep(250); });
  await dock('task-submit', {}, async (p) => { await nav(p, 'Task|Tugas'); await p.getByText('Susun laporan keuangan bulanan').first().click(); await sleep(200); await click(p, 'button', 'Submit Work|Kirim hasil'); await sleep(200); await click(p, 'button', 'Pilih file'); await sleep(250); });
  await dock('notifications', {}, (p) => nav(p, 'Notifikasi'));
  for (const [id, label] of [['umum', 'Umum'], ['island', 'Island'], ['shortcut', 'Shortcut'], ['keamanan', 'Keamanan'], ['aplikasi', 'Aplikasi']]) {
    await dock(`settings-${id}`, {}, async (p) => { await nav(p, 'Pengaturan'); await sleep(150); await click(p, 'tab', `^${label}$`); await sleep(200); });
  }

  // ── Dynamic Island ────────────────────────────────────────────────────
  const island = async (name, scn, steps, vp = { width: 760, height: 700 }, state = {}) => {
    const o = await openPage(browser, srv.url, '/bubble.html', { theme, phase: 'ready', ...scn }, vp);
    await o.page.addStyleTag({ content: 'html, body { background: #7b8884 !important; }' });
    await o.page.evaluate((s) => window.__emit('bubble-state', window.__BUBBLE_STATE(s)), state); await sleep(350);
    if (steps) await steps(o.page); await sleep(350); await shot(o.page, `${theme}-${name}`); await o.ctx.close();
  };
  const hoverIsland = async (p) => { const b = await p.locator('#bubble').boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await sleep(500); };
  await island('island-idle', {}, null, { width: 760, height: 160 });
  await island('island-idle-clear', {}, null, { width: 760, height: 160 }, { overdueTasks: 0, activeTasks: 3, inReview: 0, revision: 0 });
  await island('island-locked', {}, null, { width: 760, height: 160 }, { locked: true });
  await island('island-offline', {}, null, { width: 760, height: 160 }, { offline: true });
  await island('island-peek-dashboard', {}, hoverIsland, { width: 760, height: 260 });
  await island('island-peek-task', {}, async (p) => { await hoverIsland(p); await p.locator('[data-act="tab:task"]').click(); await sleep(400); }, { width: 760, height: 260 });
  await island('island-peek-notif', {}, async (p) => { await hoverIsland(p); await p.locator('[data-act="tab:notif"]').click(); await sleep(400); }, { width: 760, height: 260 });
  await island('island-center-tasks', {}, async (p) => { await p.locator('#bubble').click(); await sleep(900); }, { width: 760, height: 700 });
  await island('island-center-detail', {}, async (p) => { await p.locator('#bubble').click(); await sleep(900); await p.locator('.cx-card').first().click(); await sleep(600); }, { width: 760, height: 760 });
  await island('island-center-new', {}, async (p) => { await p.locator('#bubble').click(); await sleep(900); await p.getByRole('tab', { name: /baru/i }).first().click(); await sleep(600); }, { width: 760, height: 760 });
  await island('island-center-activity', {}, async (p) => { await p.locator('#bubble').click(); await sleep(900); await p.getByRole('tab', { name: /aktivitas/i }).first().click(); await sleep(600); }, { width: 760, height: 700 });
  // transient pills are produced by real app logic: overdue pill fires when overdueTasks goes 0 -> N
  await island('island-pill-overdue', {}, async (p) => { await p.evaluate(() => window.__emit('bubble-state', window.__BUBBLE_STATE({ overdueTasks: 0 }))); await sleep(300); await p.evaluate(() => window.__emit('bubble-state', window.__BUBBLE_STATE({ overdueTasks: 2 }))); await sleep(600); }, { width: 760, height: 160 });

  // ── Floating Bubble ───────────────────────────────────────────────────
  const orbS = { island: { display_mode: 'bubble' } };
  await island('bubble-orb', orbS, null, { width: 200, height: 200 });
  await island('bubble-orb-clear', orbS, null, { width: 200, height: 200 }, { overdueTasks: 0, unread: 0 });
  await island('bubble-menu', orbS, async (p) => { await p.locator('[data-act="orb"]').click(); await sleep(400); }, { width: 420, height: 420 });
  await island('bubble-more', orbS, async (p) => { await p.locator('[data-act="orb"]').click(); await sleep(300); await p.locator('[data-act="qm:more"]').click(); await sleep(400); }, { width: 420, height: 420 });
  await island('bubble-tools', orbS, async (p) => { await p.locator('[data-act="orb"]').click(); await sleep(300); await p.locator('[data-act="qm:more"]').click(); await sleep(300); await p.locator('[data-act="qm:tools"]').click(); await sleep(400); }, { width: 420, height: 420 });
}
console.log(`captured ${log.length} screenshots → ${out}`);
await browser.close(); srv.close();
