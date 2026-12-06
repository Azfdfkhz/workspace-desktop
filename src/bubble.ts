// Dynamic Island + Floating Bubble (vanilla TS on purpose: always alive, no React).
// Design: "Redesign v2" tokens + sheets "Dynamic Island — status tugas" and "Upload dengan tujuan & Quick Menu".
//   idle pill · status pills (deadline, terlambat, review, revisi, terkirim, tugas baru, disetujui, leader review)
//   upload / error pills · hover preview (Dashboard · Task · Notifikasi + drop zone) · task center (center.ts)
//   floating bubble (orb + badge) with Quick Menu (+ Lainnya: Media, Notes, Quick Tools).
import { AVATAR_COLORS } from './lib/format';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import './island/capsule.css';
import { ipc, type IslandSettings, type Notif, type Role, type TaskSummary } from './lib/ipc';
import { timeApi } from './lib/timeapi';
import { clockSecs, fmtClock, fmtCompact, fmtDurShort, hm, lastFocus, totals, type TimeSession, type TimeState } from './lib/timefmt';
import { createCenter, type UploadSummary } from './island/center';
import { h, relTime } from './island/dom';
import { fill, I, svgIcon } from './island/icons';
import { createMedia } from './island/media';
import { ACTIVE, api } from './island/model';
import {
  DEADLINE_SOON_MIN, PILL_AUTO_MS, deadlinePill, idlePill, idleText, minutesUntil, notifPill, overduePill, sentPill, taskBadge, type PillSpec,
} from './island/pills';

type S = {
  locked: boolean; offline: boolean; unread: number; phase: string;
  activeTasks: number; overdueTasks: number; inReview: number; revision: number;
  nextDue: string | null; lastUpdated: number | null; people: string[]; peopleMore: number; island: IslandSettings;
};
type View = 'center' | 'peek' | 'upload' | 'error' | 'pill' | 'idle' | 'orb';
type PeekTab = 'timer' | 'dashboard' | 'task' | 'notif';
type Qm = 'closed' | 'menu' | 'more' | 'notes' | 'tools' | 'focus';

const el = document.getElementById('bubble') as HTMLDivElement;
const live = document.getElementById('live') as HTMLDivElement;
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const PAD_W = 32; // window = capsule + body padding declared in capsule.css (16 + 16 sides)
const padH = (v: View) => (v === 'orb' ? 40 : 36); // 8 top + 28 bottom (bubble mode: 16 + 24)
const PEEK_W = 740;
const STALE_MS = 30_000;

let state: S = {
  locked: false, offline: false, unread: 0, phase: 'locked', activeTasks: 0, overdueTasks: 0, inReview: 0, revision: 0,
  nextDue: null, lastUpdated: null, people: [], peopleMore: 0, island: { behavior: 'auto', show_clock: true, show_task_indicator: true, show_notification_count: true, animation_enabled: true, expand_on_hover: true, clock_24h: true,
    display_mode: 'island', always_on_top: true, auto_collapse: true, auto_collapse_delay: 20, opacity: 1, expanded_width: 580, expanded_height: 540, stealth: false },
};
let theme: 'system' | 'light' | 'dark' = 'system';
let role: Role | null = null;
let hover = false; let pinned = false; let focused = false; let dragging = false;
let centerOpen = false; let collapseTimer: number | undefined; let pointerInside = false;
let pills: PillSpec[] = []; let pillTimer: number | undefined;
let upl: UploadSummary = { running: false, label: '', pct: 0, failed: false, failText: '' };
let peekTab: PeekTab = 'dashboard';
let peekTasks: TaskSummary[] | null = null; let peekTasksAt = 0; let peekTasksLoading = false;
let peekNotifs: Notif[] | null = null; let peekNotifsAt = 0; let peekNotifsLoading = false;
let qm: Qm = 'closed';
let curW = 0; let curH = 0; let winW = 0; let winH = 0; let token = 0; let rendering = false; let booted = false;
let lastEnterKey = ''; let enterAt = 0; const ENTER_MS = 300;
let hoverTimer: number | undefined; let shrinkTimer: number | undefined; let lastLive = ''; let lastView: View | '' = '';
const seenNotifs = new Set<string>(); let notifsSeeded = false; let alertedDue = '';
// Timer Focus (sheet "Island & Bubble"): the island only mirrors `GET timer` (+ `timer/sessions`); the heartbeat lives in Rust (timer.rs).
let tm: TimeState | null = null; let tmOff = 0; let tmBusy = false; let tmErr: string | null = null; let tmTicker: number | undefined;

// ---------- helpers ----------
const animated = () => state.island.animation_enabled && !reduceMotion?.matches;
const isBubble = () => state.island.display_mode === 'bubble';
const isLeader = () => role === 'leader' || role === 'management';
const hhmm = (d: Date, h24 = true) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: h24 ? 'h23' : 'h12' }).format(d);
const clockText = () => hhmm(new Date(), state.island.clock_24h);
const dateText = () => new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
const clockEl = () => h('span', 'clk', clockText());
const ic = (inner: string, size = 18, cls = '') => svgIcon(inner, size, cls);
const btn = (cls: string, act: string, label?: string, aria?: string) => {
  const b = h('button', cls, label); b.type = 'button'; b.dataset.act = act; if (aria) b.setAttribute('aria-label', aria); return b;
};
const AV_COLORS = AVATAR_COLORS; // website colorFor palette (shared)
const avColor = (i: string) => AV_COLORS[[...i].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length]!;
const errText = (e: unknown) => (typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)) || 'Gagal';

function applyTheme() {
  const dark = theme === 'dark' || (theme === 'system' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (theme === 'system') applyTheme(); });

// ---------- status pills (design: "Keadaan island") ----------
const PILL_ICON: Record<PillSpec['icon'], string> = {
  clock: I.clock, alert: I.alert, send: I.send, refresh: I.refresh, check: I.check, clip: I.clip, checkCircle: I.checkCircle, bell: I.bell,
};
function pillRow(p: PillSpec): HTMLElement {
  const row = h('div', 'prow pop');
  const c = h('span', `chipic ${p.tone}`); c.append(ic(PILL_ICON[p.icon], 17));
  const tx = h('div', 'ptx'); tx.append(h('span', 'ptxt', p.title), h('span', 'pcap', p.caption));
  row.append(c, tx);
  if (p.action2) row.append(btn(`pbtn ${p.action2.style === 'gray' ? '' : p.action2.style}`.trim(), 'pill2', p.action2.label));
  if (p.action) row.append(btn(`pbtn ${p.action.style === 'gray' ? '' : p.action.style}`.trim(), 'pill', p.action.label));
  // Overdue / revision stay until closed (design: "tetap sampai ditutup"); pills without action are closable too.
  if (!p.action || p.persist) { const x = btn('xbtn', 'pillx', undefined, 'Tutup'); x.append(ic(I.close, 14)); row.append(x); }
  return row;
}
function armPill() {
  window.clearTimeout(pillTimer);
  const p = pills[0];
  if (!p || p.persist || upl.running || upl.failed) return;
  pillTimer = window.setTimeout(() => { if (pointerInside) { armPill(); return; } dismissPill(); }, PILL_AUTO_MS);
}
function addPill(p: PillSpec) {
  if (state.locked || isBubble()) return;
  if (centerOpen && !p.persist) return; // the center already shows what happened
  pills = [p, ...pills.filter((x) => x.id !== p.id)].slice(0, 6);
  armPill(); render();
}
function dismissPill() {
  pills.shift(); window.clearTimeout(pillTimer); armPill(); render();
}
const note = (title: string, caption: string, tone: PillSpec['tone'] = 'red') =>
  addPill({ id: `note:${Date.now()}`, kind: 'generic', tone, icon: tone === 'red' ? 'alert' : 'check', title, caption, persist: false });

/** Timer asks "Masih mengerjakan?" (Rust saw the user come back after >= ask_after_minutes idle). Pill answers == the Focus panel's buttons == the website banner. */
const IDLE_PILL = 'idle:timer';
function dropIdlePill() { if (pills.some((x) => x.id === IDLE_PILL)) { pills = pills.filter((x) => x.id !== IDLE_PILL); armPill(); render(); } }
async function syncIdlePill() {
  if (!tmRun()) { dropIdlePill(); return; }
  const since = await ipc.timeIdlePending().catch(() => null);
  if (typeof since !== 'number' || !Number.isFinite(since) || since <= 0) { dropIdlePill(); return; }
  if (!pills.some((x) => x.id === IDLE_PILL)) addPill(idlePill(hm(since * 1000), IDLE_PILL));
}
function idleAnswer(pauseAtLast: boolean) {
  void (async () => {
    const since = await ipc.timeIdlePending().catch(() => null);
    dropIdlePill();
    ipc.timeIdleClear().catch(() => {});
    if (pauseAtLast && typeof since === 'number' && Number.isFinite(since) && since > 0) void tmAct(() => timeApi.pause(new Date(since * 1000).toISOString()));
    else void tmAct(async () => { await timeApi.confirm(); return timeApi.state(); });
  })();
}

function runPillAction() {
  const p = pills[0]; if (!p?.action) return;
  if (p.kind === 'idle') { idleAnswer(false); return; }
  const to = p.action.to; const id = p.taskId;
  dismissPill();
  if (to === 'notifications') { invoke('panel_open', { view: 'notifications' }).catch(() => {}); return; }
  openCenter();
  if (id) center.openTask(id);
}

// ---------- events derived from state / notifications ----------
async function checkNotifs() {
  try {
    const r = await ipc.api<{ items: Notif[] }>('GET', '/api/desktop/notifications?unread=1&limit=10');
    const fresh = r.items.filter((n) => !seenNotifs.has(n.id));
    r.items.forEach((n) => seenNotifs.add(n.id));
    if (!notifsSeeded) { notifsSeeded = true; return; }
    fresh.slice(0, 3).reverse().forEach((n) => addPill(notifPill(n, isLeader())));
  } catch { /* offline: the counter badge still shows the number */ }
}
async function onOverdueUp(count: number) {
  let first: { id: string; title: string } | null = null;
  try {
    const r = await api.tasks('mine', ACTIVE, 50);
    first = r.items.filter((t) => t.overdue).sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''))[0] ?? null;
  } catch { /* generic caption */ }
  addPill(overduePill(count, first));
}
async function checkDeadline() {
  if (state.locked || state.phase !== 'ready' || !state.nextDue || alertedDue === state.nextDue) return;
  const min = minutesUntil(state.nextDue);
  if (min === null || min < 0 || min > DEADLINE_SOON_MIN) return;
  alertedDue = state.nextDue;
  try {
    const r = await api.tasks('mine', ACTIVE, 50);
    const t = r.items.filter((x) => !x.overdue && x.due_at === state.nextDue)[0] ?? r.items.filter((x) => !x.overdue && x.due_at).sort((a, b) => a.due_at!.localeCompare(b.due_at!))[0];
    const p = t ? deadlinePill(t) : null;
    if (p) addPill(p);
  } catch { /* skip */ }
}

// ---------- Timer Focus (compact capsule · expanded tab · orb · focus panel) ----------
const tmNow = () => Date.now() + tmOff;
const tmRun = (): TimeSession | null => (!state.locked && state.phase === 'ready' ? tm?.running ?? null : null);
const tmSig = () => { const r = tmRun(); return r ? `${r.id}|${r.kind}|${r.title}|${r.subtitle ?? ''}` : ''; };
function setTm(next: TimeState | null) {
  const before = tmSig(); const had = !!tmRun(); const prevErr = tmErr;
  tm = next; tmErr = null;
  if (next) { const t = Date.parse(next.server_time); tmOff = Number.isNaN(t) ? 0 : t - Date.now(); ipc.timeTrack(!!next.running).catch(() => {}); }
  const has = !!tmRun();
  if (!had && has) peekTab = 'timer'; else if (had && !has && peekTab === 'timer') peekTab = 'dashboard';
  window.clearInterval(tmTicker); tmTicker = has ? window.setInterval(updateTmClocks, 1000) : undefined;
  if (booted && (tmSig() !== before || prevErr !== null)) render();
}
async function loadTime() {
  if (state.locked || state.phase !== 'ready') { if (tm) setTm(null); return; }
  try { setTm(await timeApi.state()); void syncIdlePill(); } catch { /* endpoint missing or offline: keep what we show */ }
}
/** Only the digits change every second: no relayout (same rule as the minute clock). */
function updateTmClocks() {
  const r = tmRun(); if (!r) return;
  const sec = clockSecs(tm, r, tmNow());
  el.querySelectorAll<HTMLElement>('.tmclk').forEach((n) => { const t = n.dataset.f === 'c' ? fmtCompact(sec) : fmtClock(sec); if (n.textContent !== t) n.textContent = t; });
}
const tmBtn = (cls: string, act: string, label?: string, aria?: string) => {
  const b = btn(cls, act, label, aria); b.disabled = tmBusy; return b;
};
function setTmBusy(busy: boolean) {
  tmBusy = busy;
  el.querySelectorAll<HTMLButtonElement>('[data-act="tm:pause"],[data-act="tm:break"],[data-act="tm:resume"],[data-act="tm:stop"]').forEach((b) => { b.disabled = busy; });
}
async function tmAct(fn: () => Promise<TimeState>) {
  if (tmBusy) return;
  tmErr = null; setTmBusy(true);
  try { setTm(await fn()); ipc.timeNotify().catch(() => {}); }
  catch (e) { tmErr = errText(e); if (!isBubble()) note('Timer gagal', tmErr); else render(); }
  finally { setTmBusy(false); if (tmErr && currentView() === 'peek' && peekTab === 'timer') render(); }
}
function tmResume() {
  const r = tmRun(); const lf = tm ? lastFocus(tm.sessions) : null;
  const taskId = r?.task_id ?? lf?.task_id ?? null; // a break keeps the task of the focus it came from
  if (taskId) void tmAct(() => timeApi.start(taskId));
  else invoke('panel_open', { view: 'focus' }).catch(() => {});
}
const clockSpan = (r: TimeSession, f: 'f' | 'c' = 'f') => { const sec = clockSecs(tm, r, tmNow()); const c = h('span', 'tmclk', f === 'c' ? fmtCompact(sec) : fmtClock(sec)); c.dataset.f = f; return c; };
function timerRow(r: TimeSession): HTMLElement {
  const brk = r.kind === 'break';
  const row = h('div', 'trow'); row.title = 'Klik untuk kontrol timer';
  row.append(h('span', `tm-dot${brk ? ' brk' : ''}`), h('span', 'tt', brk ? 'Istirahat' : r.title), clockSpan(r));
  if (brk) row.append(tmBtn('tbtn sage', 'tm:resume', 'Kembali bekerja'));
  return row;
}
function timerPeek(r: TimeSession): HTMLElement[] {
  const brk = r.kind === 'break'; const t = tm ? totals(tm.sessions, tmNow()) : { focus: 0, rest: 0 };
  const title = h('div', 'title'); title.append(h('span', `dot${brk ? ' warn' : ''}`), h('span', '', brk ? 'Istirahat' : r.title));
  const sub = h('div', 'sub', brk ? 'Waktu istirahat berjalan' : r.subtitle ?? 'Sedang dikerjakan');
  const big = btn('tmbig', 'tm:open', undefined, 'Buka Focus Workspace'); big.append(clockSpan(r));
  const stats = h('div', 'tstats'); stats.append(h('span', 'tstat', `Fokus ${fmtDurShort(t.focus)}`), h('span', 'tstat dim', `Istirahat ${fmtDurShort(t.rest)}`));
  const row = h('div', 'tbtns');
  if (brk) row.append(tmBtn('tbtn sage', 'tm:resume', 'Kembali bekerja'), tmBtn('tbtn stop', 'tm:stop', 'Akhiri'));
  else { const p = tmBtn('tbtn sage', 'tm:pause'); p.append(svgIcon(fill.pause, 13, '', 0), h('span', '', 'Jeda')); row.append(p, tmBtn('tbtn', 'tm:break', 'Istirahat'), tmBtn('tbtn stop', 'tm:stop', 'Selesai')); }
  row.append(btn('tlink', 'tm:open', 'Buka Focus Workspace →'));
  const out: HTMLElement[] = [title, sub, big, stats, row];
  if (tmErr) out.push(h('div', 'tmerr', tmErr));
  return out;
}
function focusPanel(r: TimeSession): HTMLElement {
  const brk = r.kind === 'break'; const p = h('div', 'fp');
  const head = h('div', 'fphead'); head.append(h('span', '', 'Focus'), h('span', `fpst${brk ? ' brk' : ''}`, brk ? 'Istirahat' : 'Aktif'));
  const big = btn('fpc tmbig', 'tm:open', undefined, 'Buka Focus Workspace'); big.append(clockSpan(r));
  const row = h('div', `fpb${brk ? ' brk' : ''}`);
  if (brk) row.append(tmBtn('tbtn sage', 'tm:resume', 'Kembali bekerja'), tmBtn('tbtn stop', 'tm:stop', 'Akhiri'));
  else { const j = tmBtn('tbtn', 'tm:pause'); j.append(svgIcon(fill.pause, 13, '', 0), h('span', '', 'Jeda')); row.append(j, tmBtn('tbtn sage', 'tm:break', 'Istirahat'), tmBtn('tbtn stop full', 'tm:stop', 'Selesai')); }
  p.append(head, h('div', 'fpt', brk ? 'Istirahat' : r.title), big, row);
  if (tmErr) p.append(h('div', 'tmerr', tmErr));
  p.append(btn('fpl', 'tm:open', 'Buka Focus Workspace →'), btn('fpl muted', 'tm:menu', 'Menu cepat'));
  return p;
}

// ---------- compact views ----------
function idleRow(): HTMLElement {
  const run = tmRun(); if (run) return timerRow(run);
  const row = h('div', 'prow');
  const c = h('span', 'chipic dark');
  if (state.locked) {
    c.append(ic(I.lock, 16));
    const tx = h('div', 'ptx'); tx.append(h('span', 'ptxt', 'Workspace terkunci'), h('span', 'pcap', 'Klik untuk membuka kunci'));
    row.append(c, tx, ic(I.chevDown, 18, 'chev')); return row;
  }
  c.append(ic(I.list, 16));
  const t = idleText({ active: state.activeTasks, overdue: state.overdueTasks, inReview: state.inReview, revision: state.revision, offline: state.offline });
  const tx = h('div', 'ptx'); const cap = h('span', 'pcap');
  t.parts.forEach((p, i) => { if (i) cap.append(' • '); if (p.bad) cap.append(h('b', '', p.text)); else cap.append(p.text); });
  tx.append(h('span', 'ptxt', t.title), cap);
  row.append(c, tx, ic(I.chevDown, 18, 'chev'));
  return row;
}
function uploadRow(): HTMLElement {
  const row = h('div', 'prow pop');
  const c = h('span', 'chipic green'); c.append(ic(I.upload, 17));
  const u = h('div', 'upl'); u.append(h('span', 'ptxt', upl.label));
  const bar = h('div', 'bar'); const i = h('i'); i.style.width = `${upl.pct}%`; bar.append(i); u.append(bar);
  row.append(c, u, h('span', 'pct', `${upl.pct}%`));
  return row;
}
function errorRow(): HTMLElement {
  const row = h('div', 'prow pop');
  const c = h('span', 'chipic red'); c.append(ic(I.alert, 17));
  const tx = h('div', 'ptx'); tx.append(h('span', 'ptxt', 'Gagal mengunggah'), h('span', 'pcap', upl.failText || 'Coba lagi'));
  row.append(c, tx, btn('retry', 'retry', 'Retry'));
  const x = btn('xbtn', 'uplx', undefined, 'Tutup'); x.append(ic(I.close, 14)); row.append(x);
  return row;
}

// ---------- hover preview (Dashboard · Task · Notifikasi) ----------
function loadPeek() {
  if (state.locked || state.phase !== 'ready') return;
  const tasksNeeded = peekTab === 'task' && !peekTasksLoading && Date.now() - peekTasksAt > STALE_MS;
  if (tasksNeeded) {
    peekTasksLoading = true;
    api.tasks('mine', ACTIVE, 12).then((r) => { peekTasks = r.items; peekTasksAt = Date.now(); }).catch(() => { peekTasks = peekTasks ?? []; })
      .finally(() => { peekTasksLoading = false; if (!centerOpen) render(); });
  }
  const notifNeeded = peekTab === 'notif' && !peekNotifsLoading && Date.now() - peekNotifsAt > STALE_MS;
  if (notifNeeded) {
    peekNotifsLoading = true;
    ipc.api<{ items: Notif[] }>('GET', '/api/desktop/notifications?limit=6').then((r) => { peekNotifs = r.items; peekNotifsAt = Date.now(); }).catch(() => { peekNotifs = peekNotifs ?? []; })
      .finally(() => { peekNotifsLoading = false; if (!centerOpen) render(); });
  }
}
const byUrgency = (a: TaskSummary, b: TaskSummary) => Number(b.overdue) - Number(a.overdue) || (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999');

function peekView(): HTMLElement {
  const { locked, offline, unread, nextDue, activeTasks: act, overdueTasks: od, inReview, revision, people, peopleMore } = state;
  const x = h('div', 'xp');
  if (peekTab === 'timer' && !tmRun()) peekTab = 'dashboard';

  const left = h('div', 'xl');
  left.append(ic(locked ? I.lock : I.clock, 20), clockEl(), h('span', 'date', dateText()));
  if (!locked) left.append(h('span', `pill${offline ? ' off' : ''}`, offline ? 'Offline' : 'Online'));

  const mid = h('div', 'xm');
  if (locked) {
    const t = h('div', 'title'); t.append(ic(I.lock, 18), h('span', '', 'Terkunci'));
    mid.append(t, h('div', 'sub', 'Klik untuk membuka kunci Workspace'));
  } else {
    const chips = h('div', 'chips'); chips.setAttribute('role', 'tablist');
    const chip = (t: PeekTab, label: string, n = 0) => {
      const b = btn(`chip${peekTab === t ? ' on' : ''}`, `tab:${t}`); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(peekTab === t));
      b.append(h('span', '', label)); if (n > 0) b.append(h('span', 'n', n > 99 ? '99+' : String(n))); return b;
    };
    if (tmRun()) chips.append(chip('timer', 'Timer'));
    chips.append(chip('dashboard', 'Dashboard'), chip('task', 'Task'), chip('notif', 'Notifikasi', unread));
    mid.append(chips);
    const run = tmRun();
    if (peekTab === 'timer' && run) {
      mid.append(...timerPeek(run));
    } else if (peekTab === 'dashboard') {
      const dot = od > 0 ? 'bad' : act > 0 ? '' : 'warn';
      const title = h('div', 'title'); title.append(h('span', `dot ${dot}`.trim()), h('span', '', act > 0 ? `${act} Task Aktif` : 'Tidak ada task aktif'));
      const sub = h('div', 'sub');
      const parts: (string | HTMLElement)[] = [];
      if (od > 0) parts.push(h('span', 'bad', `${od} Terlambat`));
      if (inReview > 0) parts.push(`${inReview} Direview`);
      if (revision > 0) parts.push(`${revision} Revisi`);
      if (!parts.length) parts.push(act > 0 ? 'Semua sesuai jadwal' : 'Semua beres');
      parts.forEach((p, i) => { if (i) sub.append(' • '); sub.append(p); });
      mid.append(title, sub);
      if (people.length > 0 || nextDue) {
        const row = h('div', 'people'); const stack = h('div', 'stack');
        people.forEach((p) => { const a = h('span', 'av', p); a.style.background = `${avColor(p)}33`; stack.append(a); });
        if (peopleMore > 0) stack.append(h('span', 'avmore', `+${peopleMore}`));
        const due = h('span', 'due'); if (nextDue) { const m = minutesUntil(nextDue); due.append('Deadline ', h('b', '', m !== null && m >= 0 && m < 60 * 24 ? hhmm(new Date(nextDue), state.island.clock_24h) : new Date(nextDue).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }))); }
        row.append(stack, due); mid.append(row);
      }
    } else if (peekTab === 'task') {
      const rows = h('div', 'rows');
      if (peekTasks === null) rows.append(h('div', 'rempty', 'Memuat tugas…'));
      else if (peekTasks.length === 0) rows.append(h('div', 'rempty', 'Tidak ada task aktif.'));
      else peekTasks.slice().sort(byUrgency).slice(0, 3).forEach((t) => {
        const b = taskBadge(t);
        const r = btn('rrow', `row:${t.id}`); r.append(h('span', `rd ${b.tone}`.trim()), h('span', 'rt', t.title), h('span', `rbadge ${b.tone}`.trim(), b.text));
        rows.append(r);
      });
      mid.append(rows);
    } else {
      const rows = h('div', 'rows');
      if (peekNotifs === null) rows.append(h('div', 'rempty', 'Memuat notifikasi…'));
      else if (peekNotifs.length === 0) rows.append(h('div', 'rempty', 'Belum ada notifikasi.'));
      else peekNotifs.slice(0, 3).forEach((n) => {
        const r = btn('rrow', 'notifs'); r.append(h('span', `rd ${n.read_at ? '' : 'info'}`.trim()), h('span', 'rt', n.title), h('span', 'rbadge', relTime(n.created_at)));
        rows.append(r);
      });
      mid.append(rows);
    }
  }

  const right = h('div', locked ? 'xr locked' : 'xr');
  const open = btn('openbtn', 'open', undefined, 'Buka Aplikasi'); open.title = 'Buka Aplikasi'; open.append(ic(I.arrowUR, 16));
  const zone = btn(`drop${dragging ? ' over' : ''}`, 'pick', undefined, 'Lampirkan file: seret file ke sini, klik untuk memilih, atau tempel link');
  zone.append(ic(I.upload, 22), h('span', '', dragging ? 'Lepas untuk mengirim' : 'Seret file ke sini'));
  if (!dragging) zone.append(h('span', 'muted', 'atau klik • tempel link'));
  right.append(open, zone);

  x.append(left, h('span', 'vline'), mid, h('span', 'vline'), right);
  return x;
}

// ---------- floating bubble + quick menu ----------
const media = createMedia(() => render());
const NOTE_KEY = 'ws-island-note';
const readNote = () => { try { return localStorage.getItem(NOTE_KEY) ?? ''; } catch { return ''; } };
const saveNote = (v: string) => { try { localStorage.setItem(NOTE_KEY, v); } catch { /* private mode: note stays in the field only */ } };

function tile(inner: string, filled: boolean, badge = 0): HTMLElement {
  const t = h('span', 'tile'); t.append(filled ? svgIcon(inner, 26, '', 0) : svgIcon(inner, 24));
  if (badge > 0) t.append(h('span', 'qb', badge > 99 ? '99+' : String(badge)));
  return t;
}
function qi(act: string, label: string, t: HTMLElement): HTMLElement {
  const b = btn('qi', act); b.append(t, h('span', 'lbl', label)); return b;
}
function qmView(): HTMLElement {
  const wrap = h('div', 'qmwrap');
  const box = h('div', 'qm'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Menu cepat');
  const close = btn('qmclose', 'qmclose', undefined, 'Tutup menu'); close.append(ic(I.close, 14));
  const head = (title: string) => {
    const hd = h('div', 'qhead'); const back = btn('qback', 'qmback', undefined, 'Kembali'); back.append(ic(I.chevLeft, 16)); hd.append(back, h('span', '', title)); return hd;
  };
  if (qm === 'focus' && tmRun()) {
    box.classList.add('focus'); box.setAttribute('aria-label', 'Panel Focus'); box.append(focusPanel(tmRun()!));
  } else if (qm === 'menu') {
    const g = h('div', 'qgrid');
    g.append(
      qi('qm:tasks', 'Tugas Saya', tile(I.checkCircle, false, state.activeTasks)),
      qi('qm:calendar', 'Kalender', tile(I.calendar, false)),
      qi('qm:notifs', 'Notifikasi', tile(I.bell, false, state.unread)),
      qi('qm:files', 'Files', tile(fill.files, true)),
      qi('qm:settings', 'Pengaturan', tile(I.swap, false)),
      qi('qm:more', 'Lainnya', tile(fill.dots, true)),
    );
    // per-tile accent colours from the sheet
    const tiles = g.querySelectorAll<HTMLElement>('.tile');
    const col = ['var(--i-accent)', 'var(--i-info)', 'var(--i-warn)', '', 'var(--i-ink-2)', 'var(--i-ink-2)'];
    tiles.forEach((t, i) => { if (col[i]) t.style.color = col[i]!; });
    box.append(g);
  } else if (qm === 'more') {
    const g = h('div', 'qgrid');
    g.append(qi('qm:media', 'Media', tile(fill.media, true)), qi('qm:notes', 'Notes', tile(fill.notes, true)), qi('qm:tools', 'Quick Tools', tile(fill.tools, true)));
    box.append(head('Lainnya'), g);
  } else if (qm === 'notes') {
    const ta = h('textarea', 'qnote'); ta.placeholder = 'Catatan cepat…'; ta.value = readNote(); ta.setAttribute('aria-label', 'Catatan cepat'); ta.maxLength = 4000;
    ta.addEventListener('input', () => saveNote(ta.value));
    const msg = h('div', 'qmsg', 'Tersimpan otomatis di komputer ini.');
    const sub = h('div', 'qsub'); sub.append(head('Notes'), ta, msg); box.append(sub);
    window.setTimeout(() => { invoke('island_focus').catch(() => {}); ta.focus(); }, 60);
  } else if (qm === 'tools') {
    const sub = h('div', 'qsub'); sub.append(head('Quick Tools'));
    const row = (act: string, icon: string, text: string, cls = '') => { const b = btn(`qrow ${cls}`.trim(), act); b.append(ic(icon, 18), h('span', '', text)); return b; };
    sub.append(row('qm:newtask', I.newTask, 'Tugas baru'), row('qm:openapp', I.app, 'Buka Aplikasi'), row('qm:lock', I.lock, 'Kunci Workspace'), row('qm:hide', I.eyeOff, 'Sembunyikan bubble', 'danger'));
    box.append(sub);
  }
  wrap.append(box, close);
  return wrap;
}
function miniPlayer(): HTMLElement {
  const mp = h('div', `mp${media.playing ? ' playing' : ''}`);
  mp.append(h('span', 'art'));
  const t = h('div', 'mpt'); t.append(h('b', '', media.title()), h('span', '', media.subtitle()));
  const c = h('div', 'mpc');
  const prev = btn('skip', 'mp:prev', undefined, 'Sebelumnya'); prev.append(svgIcon(fill.prev, 16, '', 0));
  const play = btn('play', 'mp:toggle', undefined, media.playing ? 'Jeda' : 'Putar'); play.append(svgIcon(media.playing ? fill.pause : fill.play, 18, '', 0));
  const next = btn('skip', 'mp:next', undefined, 'Berikutnya'); next.append(svgIcon(fill.next, 16, '', 0));
  c.append(prev, play, next);
  const x = h('div', 'mpx'); const stop = btn('', 'mp:stop', undefined, 'Hentikan pemutar'); stop.append(ic(I.close, 11)); x.append(stop);
  mp.append(t, c, x);
  return mp;
}
function orbRow(): HTMLElement {
  const row = h('div', 'bbrow');
  if (qm === 'focus' && !tmRun()) qm = 'closed';
  if (qm === 'closed') {
    const run = tmRun();
    const orb = btn(run ? `orb tm${run.kind === 'break' ? ' brk' : ''}` : 'orb', 'orb', undefined, run ? `Timer ${run.kind === 'break' ? 'istirahat' : run.title} berjalan. Buka panel Focus` : `Buka menu cepat${state.unread ? `, ${state.unread} notifikasi belum dibaca` : ''}`);
    if (run) { orb.title = run.kind === 'break' ? 'Istirahat' : run.title; orb.append(clockSpan(run, 'c')); }
    else orb.append(state.locked ? svgIcon(I.lock, 26) : svgIcon(fill.grid, 28, '', 0));
    const dot = state.offline ? 'off' : state.overdueTasks > 0 ? 'bad' : state.activeTasks > 0 ? 'warn' : '';
    orb.append(h('span', `sdot ${dot}`.trim()));
    if (state.unread > 0 && !state.locked) orb.append(h('span', 'ubadge', state.unread > 99 ? '99+' : String(state.unread)));
    row.append(orb);
    if (media.active) row.append(miniPlayer());
  } else row.append(qmView());
  return row;
}

// ---------- task center ----------
const center = createCenter({
  close: () => closeCenter(),
  openApp: (view, id) => { invoke('panel_open', { view, id }).catch(() => {}); closeCenter(); },
  clock24: () => state.island.clock_24h,
  clockText: () => clockText(),
  unread: () => state.unread,
  resize: () => { if (centerOpen) render(); },
  upload: (s) => { upl = s; if (!centerOpen) { armPill(); render(); } },
  sent: (i) => { if (centerOpen) return; addPill(sentPill(i.title, i.caption, i.taskId)); },
});
function openCenter() {
  if (state.locked) { invoke('bubble_toggle').catch(() => {}); return; } // locked: bring up the unlock screen
  window.clearTimeout(hoverTimer);
  centerOpen = true; hover = false; pinned = false; qm = 'closed';
  window.clearTimeout(pillTimer);
  if (!el.contains(center.root)) el.replaceChildren(center.root);
  center.show();
  invoke('island_focus').catch(() => {});
}
function closeCenter() {
  if (!centerOpen) return;
  centerOpen = false; focused = false; window.clearTimeout(collapseTimer);
  (document.activeElement as HTMLElement | null)?.blur?.();
  center.hide(); armPill(); render();
}
// Auto-collapse (FR-008/FR-035): only while the pointer is away; never during a drag, upload, save or dialog.
function armCollapse() {
  window.clearTimeout(collapseTimer);
  if (!centerOpen || !state.island.auto_collapse || pointerInside) return;
  collapseTimer = window.setTimeout(() => {
    if (!centerOpen || pointerInside) return;
    const a = document.activeElement as HTMLElement | null;
    if (center.busy() || (a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) { armCollapse(); return; }
    closeCenter();
  }, Math.max(3, state.island.auto_collapse_delay) * 1000);
}

// ---------- layout / animation ----------
const isOpen = () => !isBubble() && (dragging || (state.island.expand_on_hover && hover) || pinned || focused);
function currentView(): View {
  if (centerOpen && !state.locked) return 'center';
  if (isBubble()) return 'orb';
  if (state.locked) return isOpen() ? 'peek' : 'idle';
  if (upl.running) return 'upload';
  if (upl.failed) return 'error';
  if (pills.length) return 'pill';
  return isOpen() ? 'peek' : 'idle';
}
const VIEW_CLASS: Record<View, string> = { center: 's-center', peek: 's-peek', upload: 's-upload', error: 's-error', pill: 's-msg', idle: 's-idle', orb: 'bare' };

function measure(fixedW?: number): { w: number; h: number } {
  const cw = el.style.width; const ch = el.style.height; // restore the declared target, not a mid-transition computed value
  const t = el.style.transition;
  el.style.transition = 'none'; el.style.width = fixedW ? `${fixedW}px` : 'max-content'; el.style.height = 'auto';
  const r = el.getBoundingClientRect();
  const out = { w: Math.ceil(r.width), h: Math.ceil(r.height) };
  el.style.width = cw; el.style.height = ch; void el.offsetWidth; el.style.transition = t;
  return out;
}
function centerBox(): { w: number; h: number } {
  const c = state.island;
  const maxW = Math.max(360, window.screen.availWidth - 48 - PAD_W);
  const maxH = Math.max(320, window.screen.availHeight - 80 - padH('center'));
  const t = center.size(Math.min(c.expanded_width, maxW), Math.min(c.expanded_height, maxH));
  // Hysteresis: ignore tiny subpixel/jitter height changes while content loads, so the capsule doesn't twitch.
  if (lastView === 'center' && t.w === curW && Math.abs(t.h - curH) < 12) return { w: curW, h: curH };
  return t;
}

function render() {
  const v = currentView();
  if (v !== 'idle' && v !== 'peek') focused = false;
  el.className = VIEW_CLASS[v];
  el.classList.toggle('od', v === 'idle' && state.overdueTasks > 0 && !state.locked);
  el.classList.toggle('stealth', state.island.stealth && v === 'idle' && !state.locked);
  el.classList.toggle('noanim', !animated());
  // Entry animation only when what's on screen really changed (view, peek tab, quick menu, current pill) — never on a data refresh.
  const enterKey = `${v}|${peekTab}|${qm}|${v === 'pill' ? pills[0]?.id ?? '' : ''}`;
  if (enterKey !== lastEnterKey) { lastEnterKey = enterKey; enterAt = performance.now(); }
  const enterElapsed = performance.now() - enterAt;
  const entering = animated() && enterElapsed < ENTER_MS;
  el.classList.toggle('enter', entering);
  el.style.setProperty('--enter-delay', entering ? `-${Math.round(enterElapsed)}ms` : '0ms');
  document.body.classList.toggle('bubble-mode', v === 'orb');
  el.style.setProperty('--op', String(Math.min(1, Math.max(0.4, state.island.opacity))));
  if (v === 'peek') loadPeek();
  // Cross-fade between different views (idle <-> peek <-> pill ...): keep the old content as a fading ghost. Not for the Control Center (its root is reused).
  let ghost: HTMLElement | null = null;
  el.querySelectorAll(':scope > .ghost').forEach((g) => g.remove());
  if (animated() && lastView !== '' && lastView !== v && lastView !== 'center' && v !== 'center' && el.firstChild) {
    ghost = document.createElement('div'); ghost.className = 'ghost'; ghost.setAttribute('aria-hidden', 'true');
    while (el.firstChild) ghost.appendChild(el.firstChild);
  }
  rendering = true;
  if (v === 'center') { if (!el.contains(center.root)) el.replaceChildren(center.root); center.refreshChrome(); }
  else el.replaceChildren(v === 'peek' ? peekView() : v === 'upload' ? uploadRow() : v === 'error' ? errorRow() : v === 'pill' ? pillRow(pills[0]!) : v === 'orb' ? orbRow() : idleRow());
  if (ghost) { const g = ghost; el.appendChild(g); window.setTimeout(() => g.remove(), 220); }
  queueMicrotask(() => { rendering = false; });
  const { w, h: hh } = v === 'center' ? centerBox() : v === 'peek' ? measure(PEEK_W) : measure();
  const tW = w + PAD_W; const tH = hh + padH(v);
  if (lastView === v && w === curW && hh === curH && winW === tW && winH === tH) { announce(v); return; }
  lastView = v;
  const tk = ++token;
  window.clearTimeout(shrinkTimer);
  const needW = Math.max(winW, tW); const needH = Math.max(winH, tH);
  const setBox = () => { el.style.width = v === 'orb' ? '' : `${w}px`; el.style.height = v === 'orb' ? '' : `${hh}px`; };
  const resizeWin = (rw: number, rh: number) =>
    invoke<{ width?: number; height?: number }>('island_resize', { width: rw, height: rh })
      .then((res) => { if (tk === token && res?.width && res?.height) { winW = res.width; winH = res.height; } })
      .catch(() => {});
  // The window never shrinks before the capsule transition ends, so nothing is clipped mid-animation.
  const finish = () => {
    shrinkTimer = window.setTimeout(() => {
      if (tk !== token || (winW <= tW && winH <= tH)) return;
      winW = tW; winH = tH;
      void resizeWin(tW, tH);
    }, animated() ? 440 : 30); // > the 380 ms capsule morph, so the window never shrinks under a moving capsule
  };
  if (needW > winW || needH > winH || winW === 0) {
    winW = needW; winH = needH;
    void resizeWin(needW, needH).finally(() => { if (tk === token) requestAnimationFrame(() => { setBox(); finish(); }); });
  } else { setBox(); finish(); }
  curW = w; curH = hh;
  announce(v);
}

function announce(v: View) {
  const { activeTasks: a, overdueTasks: o, unread, locked, offline } = state;
  const run = tmRun();
  const msg = locked ? 'Workspace terkunci' : `${run ? `Timer ${run.kind === 'break' ? 'istirahat' : run.title} berjalan. ` : ''}${a} task aktif, ${o} terlambat, ${unread} notifikasi baru${offline ? ', offline' : ''}`;
  el.removeAttribute('title');
  if (v === 'center') { el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Pusat tugas Workspace'); }
  else if (v === 'idle') { el.setAttribute('role', 'button'); el.setAttribute('aria-label', `Perbesar island. ${msg}`); }
  else if (v === 'orb') { el.removeAttribute('role'); el.setAttribute('aria-label', 'Floating bubble Workspace'); }
  else { el.setAttribute('role', 'group'); el.setAttribute('aria-label', v === 'pill' ? `Status: ${pills[0]?.title ?? ''}. ${pills[0]?.caption ?? ''}` : 'Island Workspace'); }
  if (msg !== lastLive) { lastLive = msg; live.textContent = msg; }
}

// Only the clock text changes each minute: no relayout. Deadline-soon is re-checked once a minute (no extra API call unless due).
function tick() {
  const txt = clockText();
  el.querySelectorAll('.clk').forEach((n) => { if (n.textContent !== txt) n.textContent = txt; });
  void checkDeadline();
  void loadTime(); // safety net: the island also re-reads on `time-changed`, this covers a missed event
  window.setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}

const signature = () => JSON.stringify([centerOpen, state.activeTasks, state.overdueTasks, state.inReview, state.revision, state.unread, state.locked, state.offline, state.nextDue, state.people, state.peopleMore, state.island]);
function setState(s: Partial<S>) {
  const before = signature();
  const prev = { overdue: state.overdueTasks, unread: state.unread, ready: state.phase === 'ready', locked: state.locked };
  state = { ...state, ...s, island: { ...state.island, ...(s.island ?? {}) } };
  if (state.phase === 'ready' && !role) void ipc.getPhase().then((r) => { role = r.me?.role ?? null; }).catch(() => {});
  if (state.phase !== 'ready') { role = null; notifsSeeded = false; seenNotifs.clear(); }
  if (prev.ready && !state.locked) {
    if (state.overdueTasks > prev.overdue) void onOverdueUp(state.overdueTasks);
    if (state.unread > prev.unread) void checkNotifs();
    void checkDeadline();
  } else if (state.phase === 'ready' && !prev.ready) { void checkNotifs(); void checkDeadline(); } // checkNotifs seeds the seen-set silently
  if (state.phase === 'ready' && ((!prev.ready) || (prev.locked && !state.locked))) void loadTime();
  if (state.locked) { if (centerOpen) { centerOpen = false; center.hide(); } pills = []; qm = 'closed'; if (tm) setTm(null); }
  else if (state.phase !== 'ready' && tm) setTm(null);
  if (booted && signature() !== before) render();
}

// ---------- files / links dropped on the island ----------
async function attach(paths: string[], link: string | null) {
  if (state.locked) { invoke('panel_open', {}).catch(() => {}); return; }
  try {
    const r = paths.length ? await ipc.checkFiles(paths) : { files: [], skipped: 0 };
    if (!r.files.length && !link) { note('Tidak ada file yang valid', r.skipped > 0 ? 'Bukan file biasa atau kosong' : 'Coba file lain'); return; }
    openCenter();
    center.startSend(r.files, link);
    if (r.skipped > 0) note(`${r.skipped} file dilewati`, 'Bukan file biasa atau kosong');
  } catch (e) { note('Gagal membaca file', errText(e)); }
}
async function pickFile() {
  if (state.locked) { invoke('panel_open', {}).catch(() => {}); return; }
  try { const f = await ipc.pickFile(); if (f) await attach([f.path], null); } catch (e) { note('Gagal memilih file', errText(e)); }
}
listen<{ paths: string[] }>('tauri://drag-enter', () => { if (centerOpen) center.setDragOver(true); else { dragging = true; render(); } });
listen('tauri://drag-leave', () => { if (centerOpen) center.setDragOver(false); else { dragging = false; render(); } });
listen<{ paths: string[] }>('tauri://drag-drop', (e) => {
  const paths = e.payload?.paths ?? [];
  if (centerOpen) { center.setDragOver(false); void center.drop(paths); return; }
  dragging = false; void attach(paths, null);
});
window.addEventListener('paste', (e) => {
  if (centerOpen && (e.target as HTMLElement | null)?.closest?.('input,textarea,select')) return;
  if ((e.target as HTMLElement | null)?.closest?.('.qnote')) return;
  const t = e.clipboardData?.getData('text/plain')?.trim() ?? '';
  if (/^https?:\/\/\S+$/i.test(t)) { e.preventDefault(); if (centerOpen) center.paste(t); else void attach([], t); }
});

// ---------- interaction ----------
const setHover = (v: boolean) => {
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(() => { if (hover !== v) { hover = v; if (!centerOpen) render(); } }, v ? 140 : 320);
};
el.addEventListener('mouseenter', () => { pointerInside = true; window.clearTimeout(collapseTimer); setHover(true); });
el.addEventListener('mouseleave', () => { pointerInside = false; armCollapse(); setHover(false); });
// "Click outside" (FR-008): the island window lost focus. Skipped while something must stay open.
window.addEventListener('blur', () => {
  window.clearTimeout(hoverTimer);
  if (centerOpen && !center.busy()) closeCenter();
  let dirty = false;
  if (qm !== 'closed') { qm = 'closed'; tmErr = null; dirty = true; }
  if (pinned || hover) { pinned = false; hover = false; dirty = true; }
  if (dirty && !centerOpen) render();
});
// Keyboard focus keeps the preview open (tabbing between chips); a mouse click's focus does not.
el.addEventListener('focusin', (e) => { if (!focused && (e.target as HTMLElement).matches?.(':focus-visible') && currentView() === 'idle') { focused = true; render(); } });
el.addEventListener('focusout', (e) => { if (!rendering && focused && !el.contains(e.relatedTarget as Node | null)) { focused = false; render(); } });
el.addEventListener('contextmenu', (e) => {
  const t = e.target as HTMLElement;
  if (t.closest('input,textarea')) return; // keep the native copy/paste menu in text fields
  e.preventDefault();
  if (centerOpen || isBubble() || pills.length) return;
  pinned = !pinned; render();
});

function setQm(n: Qm) { qm = n; if (n === 'closed') tmErr = null; render(); }
function doAct(a: string) {
  if (a === 'pick') void pickFile();
  else if (a === 'open') invoke('panel_open', {}).catch(() => {});
  else if (a === 'notifs') invoke('panel_open', { view: 'notifications' }).catch(() => {});
  else if (a.startsWith('tab:')) { tmErr = null; peekTab = a.slice(4) as PeekTab; render(); }
  else if (a.startsWith('row:')) { const id = a.slice(4); openCenter(); center.openTask(id); }
  else if (a === 'pill') runPillAction();
  else if (a === 'pill2') { if (pills[0]?.kind === 'idle') idleAnswer(true); }
  else if (a === 'pillx') dismissPill();
  else if (a === 'retry') { center.retryFailed(); }
  else if (a === 'uplx') { center.clearUploads(); }
  else if (a === 'orb') setQm(tmRun() ? 'focus' : 'menu');
  else if (a === 'tm:pause') void tmAct(() => timeApi.pause());
  else if (a === 'tm:break') void tmAct(() => timeApi.break());
  else if (a === 'tm:stop') void tmAct(() => timeApi.stop());
  else if (a === 'tm:resume') tmResume();
  else if (a === 'tm:open') { if (qm !== 'closed') setQm('closed'); invoke('panel_open', { view: 'focus' }).catch(() => {}); }
  else if (a === 'tm:menu') setQm('menu');
  else if (a === 'qmclose') setQm('closed');
  else if (a === 'qmback') setQm(qm === 'notes' || qm === 'tools' ? 'more' : 'menu');
  else if (a === 'qm:more') setQm('more');
  else if (a === 'qm:notes') setQm('notes');
  else if (a === 'qm:tools') setQm('tools');
  else if (a === 'qm:media') { void media.pick().then((ok) => { if (ok) setQm('closed'); }); }
  else if (a === 'qm:tasks') { setQm('closed'); invoke('panel_open', { view: 'tasks' }).catch(() => {}); }
  else if (a === 'qm:notifs') { setQm('closed'); invoke('panel_open', { view: 'notifications' }).catch(() => {}); }
  else if (a === 'qm:settings') { setQm('closed'); invoke('panel_open', { view: 'settings' }).catch(() => {}); }
  else if (a === 'qm:calendar') { setQm('closed'); ipc.openWeb('/calendar').catch(() => {}); }
  else if (a === 'qm:files') { setQm('closed'); ipc.openWeb('/files').catch(() => {}); }
  else if (a === 'qm:openapp') { setQm('closed'); invoke('panel_open', {}).catch(() => {}); }
  else if (a === 'qm:newtask') { setQm('closed'); openCenter(); center.openNew(); }
  else if (a === 'qm:lock') { setQm('closed'); ipc.lockNow().catch(() => {}); }
  else if (a === 'qm:hide') { setQm('closed'); invoke('bubble_set_visible', { visible: false }).catch(() => {}); }
  else if (a === 'mp:toggle') media.toggle();
  else if (a === 'mp:next') media.next();
  else if (a === 'mp:prev') media.prev();
  else if (a === 'mp:stop') media.stop();
}
el.addEventListener('pointerdown', (e) => {
  if (centerOpen) return;
  const tgt = e.target as HTMLElement;
  if (currentView() === 'idle' && tgt.closest('[data-act]')) window.clearTimeout(hoverTimer);
});
el.addEventListener('click', (e) => {
  if (centerOpen) return;
  const tgt = e.target as HTMLElement;
  const act = tgt.closest<HTMLElement>('[data-act]')?.dataset.act;
  if (act) { doAct(act); return; }
  const v = currentView();
  if (v === 'idle') {
    window.clearTimeout(hoverTimer);
    if (tmRun()) { pinned = true; peekTab = 'timer'; render(); invoke('island_focus').catch(() => {}); return; }
    openCenter();
    return;
  }
  if (v === 'pill') {
    const p = pills[0];
    if (p?.kind === 'idle') return;
    if (tmRun()) { pinned = true; peekTab = 'timer'; dismissPill(); invoke('island_focus').catch(() => {}); return; }
    dismissPill(); openCenter();
    return;
  }
  if (v === 'peek' || v === 'upload') openCenter();
});
el.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (centerOpen) { if (!center.back()) closeCenter(); return; }
    if (qm === 'more' || qm === 'notes' || qm === 'tools') { setQm(qm === 'more' ? 'menu' : 'more'); return; }
    if (qm !== 'closed') { setQm('closed'); return; }
    if (pills.length) { dismissPill(); return; }
    if (pinned || hover || focused) { pinned = false; hover = false; focused = false; render(); }
    el.blur(); return;
  }
  if (centerOpen) return;
  if ((e.key === 'Enter' || e.key === ' ') && t === el && currentView() === 'idle') {
    e.preventDefault();
    if (tmRun()) { pinned = true; peekTab = 'timer'; render(); }
    else openCenter();
  }
});
reduceMotion?.addEventListener?.('change', () => render());

// ---------- boot ----------
listen<S>('bubble-state', (e) => setState(e.payload));
listen('time-changed', () => { void loadTime(); });
listen('time-idle-return', () => { void syncIdlePill(); });
listen<{ theme?: 'system' | 'light' | 'dark' }>('settings-changed', (e) => { if (e.payload?.theme) { theme = e.payload.theme; applyTheme(); } });
listen<{ action: 'toggle' | 'expand' | 'collapse' | 'quick_create' }>('island-shortcut', (e) => {
  const act = e.payload?.action;
  if (act === 'collapse') { hover = false; pinned = false; focused = false; qm = 'closed'; closeCenter(); render(); return; }
  if (state.locked) {
    if (act === 'quick_create') note('Workspace terkunci', 'Buka kunci untuk membuat tugas');
    else { pinned = act === 'expand' ? true : !pinned; render(); }
    return;
  }
  if (act === 'toggle') { if (centerOpen) closeCenter(); else openCenter(); }
  else if (act === 'expand') { if (!centerOpen) openCenter(); }
  else if (act === 'quick_create') { if (!centerOpen) openCenter(); center.openNew(); }
});
const fontsReady = Promise.race([
  document.fonts?.ready.catch(() => {}) ?? Promise.resolve(),
  new Promise<void>((r) => window.setTimeout(r, 600)),
]);
applyTheme();
Promise.all([
  invoke<S>('bubble_state').then((s) => setState(s)).catch(() => {}),
  ipc.getSettings().then((s) => { theme = s.theme; applyTheme(); }).catch(() => {}),
  fontsReady,
]).finally(() => {
  booted = true;
  render();
});
window.setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
