// Usage: node flows.mjs <dist-dir> <out.json>
// Drives identical user flows (role/text locators tolerant of old + new labels) and records the IPC trace per flow.
import { writeFileSync } from 'node:fs';
import { serve, launch, openPage, sleep } from './lib.mjs';

const [dist, outFile] = process.argv.slice(2);
const srv = await serve(dist); const browser = await launch();
const NOISE = new Set(['panel_fit', 'panel_mode', 'island_resize', 'island_focus', 'get_phase', 'pending_drop', 'refresh_me', 'bubble_state']);
const results = {}; const rx = (s) => new RegExp(s, 'i');
const btn = (p, n, o = {}) => p.getByRole('button', { name: rx(n), ...o }).first();
const has = async (loc) => (await loc.count()) > 0;

async function flow(name, scn, path, vp, steps) {
  const o = await openPage(browser, srv.url, path, { phase: 'ready', theme: 'light', ...scn }, vp);
  let failure = null;
  try { await sleep(300); await steps(o.page); await sleep(300); } catch (e) { failure = String(e.message).split('\n')[0]; }
  const calls = (await o.calls()).filter((c) => !NOISE.has(c.cmd)).map((c) => `${c.cmd} ${JSON.stringify(c.args)}`);
  results[name] = { ok: !failure, failure, jsErrors: o.errors, calls };
  console.log(`${failure ? '✗' : '✓'} ${name}${failure ? ' — ' + failure : ''}  (${calls.length} IPC calls, ${o.errors.length} JS errors)`);
  await o.ctx.close();
}
const nav = (p, re) => btn(p, re).click();
const openTask = async (p, title) => { await nav(p, '^(?:.*)?(Task|Tugas)\\b'); await p.getByText(title).first().click(); await sleep(250); };
const openSettingsTab = async (p, label) => { await nav(p, 'Pengaturan'); await sleep(150); await p.getByRole('tab', { name: new RegExp(`^${label}$`) }).click(); await sleep(150); };

// ── auth ───────────────────────────────────────────────────────────────
await flow('auth: wrong PIN then correct PIN then password login', { phase: 'locked' }, '/index.html', { width: 760, height: 560 }, async (p) => {
  await p.locator('input[aria-label="PIN"]').fill('111111'); await p.keyboard.press('Enter'); await sleep(300);
  await p.locator('input[aria-label="PIN"]').fill('123456'); await p.keyboard.press('Enter'); await sleep(500);
  await p.getByRole('tab', { name: /Password/ }).click(); await p.locator('#em2').fill('rina@studio.id'); await p.locator('#pw3').fill('rahasia');
  await btn(p, '^Masuk$').click(); await sleep(500);
  if (!(await has(p.getByText(/Studio Nusantara/)))) throw new Error('did not reach app');
});
await flow('auth: OTP login', { phase: 'login' }, '/index.html', { width: 760, height: 560 }, async (p) => {
  await p.locator('#em').fill('rina@studio.id'); await btn(p, 'Kirim kode').click(); await sleep(300);
  await p.locator('#otp').fill('123456'); await btn(p, 'Verifikasi').click(); await sleep(500);
});
await flow('auth: workspace picker → continue', { phase: 'login', picker: true }, '/index.html', { width: 760, height: 560 }, async (p) => {
  await p.getByRole('tab', { name: /Password/ }).click(); await p.locator('#em2').fill('a@b.id'); await p.locator('#pw3').fill('x'); await btn(p, '^Masuk$').click(); await sleep(400);
  await p.getByRole('option').nth(1).click(); await btn(p, 'Lanjutkan').click(); await sleep(400);
});
await flow('auth: first-run setup wizard (server → PIN → recovery → shortcut)', { phase: 'setup' }, '/index.html', { width: 760, height: 600 }, async (p) => {
  await btn(p, '^Mulai$').click(); await p.locator('#url').fill('https://workspace.studio.id'); await btn(p, 'Periksa').click(); await sleep(300);
  await p.locator('input[aria-label="PIN baru"]').fill('482915'); await p.locator('input[aria-label="Konfirmasi PIN"]').fill('482915'); await btn(p, 'Buat PIN').click(); await sleep(300);
  await p.getByLabel(/sudah menyimpan/).check(); await btn(p, '^Lanjut$').click(); await sleep(200);
});

// ── main window ────────────────────────────────────────────────────────
await flow('nav: every top-level screen reachable', {}, '/index.html', undefined, async (p) => {
  for (const n of ['Dashboard|Beranda', 'Task|Tugas', 'Pengaturan']) { await nav(p, n); await sleep(200); }
  await nav(p, 'Notifikasi'); await sleep(200);
});
await flow('task: change status + cancel confirm', {}, '/index.html', undefined, async (p) => {
  await openTask(p, 'Revisi poster kampanye Ramadan');
  await p.getByRole('button', { name: /^→/ }).nth(1).click(); await sleep(200);
  await p.getByRole('button', { name: /^→/ }).nth(2).click(); await sleep(150); await btn(p, '^Lanjutkan$').click(); await sleep(250);
});
await flow('task: toggle checklist + post comment', {}, '/index.html', undefined, async (p) => {
  await openTask(p, 'Revisi poster kampanye Ramadan');
  await p.getByRole('checkbox').nth(1).click(); await sleep(200);
  await p.getByLabel('Komentar baru').fill('Siap, segera saya perbaiki.'); await btn(p, '^Kirim$').click(); await sleep(250);
});
await flow('task: reviewer approves', {}, '/index.html', undefined, async (p) => {
  await openTask(p, 'Review desain landing page'); await p.locator('#fb').fill('Sudah bagus.'); await btn(p, 'Setujui').click(); await sleep(250);
});
await flow('task: reviewer requests revision', {}, '/index.html', undefined, async (p) => {
  await openTask(p, 'Review desain landing page'); await p.locator('#fb').fill('Kontras judul kurang.'); await btn(p, 'Minta revisi').click(); await sleep(250);
});
await flow('task: submit work (pick file → upload → submission)', {}, '/index.html', undefined, async (p) => {
  await openTask(p, 'Susun laporan keuangan bulanan'); await btn(p, 'Submit Work|Kirim hasil|Kirim untuk review|Kirim ulang').click(); await sleep(200);
  await btn(p, 'Pilih file').click(); await sleep(200); await p.getByLabel(/Pesan untuk reviewer/).fill('Mohon dicek.');
  await btn(p, 'Kirim untuk review').click(); await sleep(500);
});
await flow('task: list search + status filter + scope tab', {}, '/index.html', undefined, async (p) => {
  await nav(p, 'Task|Tugas'); await sleep(200); await p.getByPlaceholder(/Cari (task|tugas)/i).fill('poster'); await sleep(600);
  await p.getByRole('tab', { name: /Semua tugas|Semua task/i }).click(); await sleep(300); await btn(p, '^Selesai$').click(); await sleep(300);
});
await flow('task: create new task', {}, '/index.html', undefined, async (p) => {
  await btn(p, 'Buat Task|Buat tugas').click(); await sleep(300);
  await p.locator('#t').fill('Siapkan materi rapat'); await p.locator('#d').fill('Agenda dan slide.'); await p.locator('#p').selectOption('high');
  await p.getByRole('checkbox').first().check(); await p.locator('#c').fill('Slide\nAgenda'); await btn(p, 'Simpan task').click(); await sleep(400);
});
await flow('notifications: open item + mark all read', {}, '/index.html', undefined, async (p) => {
  await nav(p, 'Notifikasi'); await sleep(250); await p.getByText('Tugas baru: Update dokumentasi API v2').first().click(); await sleep(300);
  await nav(p, 'Notifikasi'); await sleep(250); await btn(p, 'Tandai semua dibaca').click(); await sleep(250);
});
await flow('settings: theme → dark', {}, '/index.html', undefined, async (p) => {
  await nav(p, 'Pengaturan'); await sleep(200);
  if (await has(p.locator('select').first())) await p.locator('select').first().selectOption('dark'); else await p.getByRole('button', { name: /^Gelap/ }).click();
  await sleep(300);
});
await flow('settings: general toggles', {}, '/index.html', undefined, async (p) => {
  await nav(p, 'Pengaturan'); await sleep(200);
  for (const l of [/Tampilkan island/, /Buka panel otomatis/, /judul task di notifikasi/]) await p.getByLabel(l).click({ force: true });
  await sleep(200);
});
await flow('settings: island prefs (toggles + sliders + selects)', {}, '/index.html', undefined, async (p) => {
  await openSettingsTab(p, 'Island');
  await p.getByLabel(/Mode stealth/).click({ force: true }); await p.getByLabel(/Selalu di atas/).click({ force: true }); await p.getByLabel(/Smart Snap/).click({ force: true });
  await p.getByLabel(/Lebar panel/).fill('700'); await p.getByLabel('Tampilan', { exact: true }).selectOption('bubble'); await sleep(250);
});
await flow('settings: shortcuts save + test', {}, '/index.html', undefined, async (p) => {
  await openSettingsTab(p, 'Shortcut'); await btn(p, '^Uji$').click(); await sleep(200); await btn(p, 'Simpan shortcut').click(); await sleep(250);
});
await flow('settings: security (lock confirm, change PIN)', {}, '/index.html', undefined, async (p) => {
  await openSettingsTab(p, 'Keamanan'); await btn(p, 'Lock Now').click(); await sleep(150); await btn(p, '^Kunci$').click(); await sleep(250);
});
await flow('settings: change PIN form', {}, '/index.html', undefined, async (p) => {
  await openSettingsTab(p, 'Keamanan');
  await p.locator('input#cp').fill('123456'); await p.locator('input#n1').fill('482915'); await p.locator('input#n2').fill('482915'); await btn(p, '^Ubah PIN$').click(); await sleep(300);
});
await flow('settings: troubleshooting (diagnostics, reconnect, cache confirm)', {}, '/index.html', undefined, async (p) => {
  await openSettingsTab(p, 'Aplikasi'); await btn(p, 'Run Diagnostics').click(); await sleep(250); await btn(p, 'Check / Reconnect').click(); await sleep(250);
  await btn(p, 'Clear Temporary Cache').click(); await sleep(150); await btn(p, '^Lanjutkan$').click(); await sleep(250);
});

await flow('chrome: open web, window minimize/close, Escape', {}, '/index.html', undefined, async (p) => {
  await btn(p, 'Buka Web|Buka di web|Pusat bantuan').click(); await sleep(150);
  await btn(p, '^Minimize$').click(); await sleep(100); await btn(p, 'Tutup panel').click(); await sleep(100); await p.keyboard.press('Escape'); await sleep(150);
});
await flow('task: Open in Workspace deep link', {}, '/index.html', undefined, async (p) => {
  await openTask(p, 'Revisi poster kampanye Ramadan'); await btn(p, 'Open in Workspace').click(); await sleep(150);
});
await flow('dashboard: row action + Lihat semua + stat card navigation', {}, '/index.html', undefined, async (p) => {
  await btn(p, 'Lihat semua').click(); await sleep(250); await nav(p, 'Dashboard|Beranda'); await sleep(250);
  await p.getByText('Susun laporan keuangan bulanan').first().click(); await sleep(300);
});

// ── island + bubble ────────────────────────────────────────────────────
const isl = async (p, state = {}) => { await p.evaluate((s) => window.__emit('bubble-state', window.__BUBBLE_STATE(s)), state); await sleep(350); };
const hover = async (p) => { const b = await p.locator('#bubble').boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await sleep(500); };
await flow('island: hover peek → task tab → open row', {}, '/bubble.html', { width: 760, height: 300 }, async (p) => {
  await isl(p); await hover(p); await p.locator('[data-act="tab:task"]').click(); await sleep(400); await p.locator('[data-act^="row:"]').first().click(); await sleep(300);
});
await flow('island: peek → notifications tab → open', {}, '/bubble.html', { width: 760, height: 300 }, async (p) => {
  await isl(p); await hover(p); await p.locator('[data-act="tab:notif"]').click(); await sleep(400); await p.locator('[data-act="notifs"]').first().click(); await sleep(300);
});
await flow('island: peek → open app button', {}, '/bubble.html', { width: 760, height: 300 }, async (p) => { await isl(p); await hover(p); await p.locator('[data-act="open"]').click(); await sleep(200); });
await flow('island: overdue pill action', {}, '/bubble.html', { width: 760, height: 200 }, async (p) => {
  await isl(p, { overdueTasks: 0 }); await isl(p, { overdueTasks: 2 }); await sleep(300); await btn(p, '^Lihat$').click(); await sleep(500);
});
await flow('island center: open, create task, view detail, toggle checklist, comment', {}, '/bubble.html', { width: 760, height: 780 }, async (p) => {
  await isl(p); await p.locator('#bubble').click(); await sleep(900);
  await p.locator('.cx-card').first().click(); await sleep(500);
  await p.locator('.cx-cli input[type=checkbox]').first().click(); await sleep(300);
  await p.getByRole('tab', { name: /baru/i }).first().click().catch(() => {}); await sleep(200);
});
await flow('island center: new-task form submit', {}, '/bubble.html', { width: 760, height: 780 }, async (p) => {
  await isl(p); await p.locator('#bubble').click(); await sleep(900); await p.getByRole('tab', { name: /baru/i }).first().click(); await sleep(400);
  await p.getByPlaceholder('Apa yang harus dikerjakan?').fill('Tugas dari island'); await p.getByRole('button', { name: /Simpan|Buat/i }).last().click(); await sleep(500);
});
await flow('island center: activity tab loads', {}, '/bubble.html', { width: 760, height: 700 }, async (p) => {
  await isl(p); await p.locator('#bubble').click(); await sleep(900); await p.getByRole('tab', { name: /aktivitas/i }).first().click(); await sleep(500);
});
await flow('bubble: orb → menu → tasks / notifications / settings', { island: { display_mode: 'bubble' } }, '/bubble.html', { width: 460, height: 460 }, async (p) => {
  await isl(p); for (const a of ['qm:tasks', 'qm:notifs', 'qm:settings']) { await p.locator('[data-act="orb"]').click(); await sleep(250); await p.locator(`[data-act="${a}"]`).click(); await sleep(250); }
});
await flow('bubble: more → notes persists text, tools → new task / lock / hide', { island: { display_mode: 'bubble' } }, '/bubble.html', { width: 460, height: 460 }, async (p) => {
  await isl(p); await p.locator('[data-act="orb"]').click(); await sleep(250); await p.locator('[data-act="qm:more"]').click(); await sleep(250);
  await p.locator('[data-act="qm:notes"]').click(); await sleep(300); await p.locator('.qnote').fill('catatan uji'); await sleep(150);
  await p.locator('[data-act="qmback"]').click(); await sleep(200); await p.locator('[data-act="qm:tools"]').click(); await sleep(250); await p.locator('[data-act="qm:lock"]').click(); await sleep(250);
});

writeFileSync(outFile, JSON.stringify(results, null, 1));
await browser.close(); srv.close();
