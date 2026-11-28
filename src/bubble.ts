// Dynamic Island (vanilla TS on purpose: always alive, no React). PRD FR-03..FR-08 + design "glass island".
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type IslandCfg = {
  behavior: 'auto' | 'compact'; show_clock: boolean; show_task_indicator: boolean; show_notification_count: boolean;
  animation_enabled: boolean; expand_on_hover: boolean; clock_24h: boolean;
};
type S = {
  locked: boolean; offline: boolean; unread: number; phase: string;
  activeTasks: number; overdueTasks: number; inReview: number; revision: number;
  nextDue: string | null; lastUpdated: number | null; people: string[]; peopleMore: number; island: IslandCfg;
};

const el = document.getElementById('bubble') as HTMLDivElement;
const live = document.getElementById('live') as HTMLDivElement;
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const PAD_W = 24; const PAD_H = 22; // window = capsule + padding declared in bubble.html (12+12 sides, 6 top + 16 bottom)

let state: S = {
  locked: false, offline: false, unread: 0, phase: 'locked', activeTasks: 0, overdueTasks: 0, inReview: 0, revision: 0,
  nextDue: null, lastUpdated: null, people: [], peopleMore: 0,
  island: { behavior: 'auto', show_clock: true, show_task_indicator: true, show_notification_count: true, animation_enabled: true, expand_on_hover: true, clock_24h: true },
};
let hover = false; let pinned = false; let focused = false; let dragging = false;
let dropMsg: { text: string; kind: 'ok' | 'err' } | null = null; let dropTimer: number | undefined;
let curW = 0; let curH = 0; let token = 0; let rendering = false;
let hoverTimer: number | undefined; let lastLive = '';

// ---------- helpers ----------
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n;
}
const svg = (inner: string, size: number, cls = '') => { const w = h('span'); w.style.display = 'inline-flex'; w.innerHTML = `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`; return w; };
const ICON = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5h4"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.5-3.2 2.8-5 5.5-5s5 1.8 5.5 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M17.5 14.4c2 .5 3.3 2.2 3.6 4.6"/>',
  arrow: '<path d="M7 17 17 7M9 7h8v8"/>',
  drop: '<path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M12 4v10M8 10l4 4 4-4"/>',
  lock: '<rect x="4" y="10.5" width="16" height="10" rx="2.5" fill="currentColor" stroke="none"/><path d="M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5"/>',
};
const animated = () => state.island.animation_enabled && !reduceMotion?.matches;
const hhmm = (d: Date, h24 = true) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: h24 ? 'h23' : 'h12' }).format(d);
const clockText = () => hhmm(new Date(), state.island.clock_24h);
const dateText = () => new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
const clockEl = (cls = '') => h('span', `clk ${cls}`.trim(), clockText());

function fmtDue(iso: string): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '—';
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(d) - start(new Date())) / 86400000);
  const t = hhmm(d, state.island.clock_24h);
  if (days === 0) return `Hari ini ${t}`;
  if (days === 1) return `Besok ${t}`;
  return `${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} ${t}`;
}
// Green = nothing active, orange = active tasks, red = overdue. Notifications are a separate (blue) badge.
const dotKind = () => (state.overdueTasks > 0 ? 'bad' : state.activeTasks > 0 ? 'warn' : '');
const AV_COLORS = ['#6d8cf5', '#59c08a', '#e57f7f', '#a98be8', '#e5a95c'];
const avColor = (i: string) => AV_COLORS[[...i].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length];

// ---------- compact ----------
function compactRow(): HTMLElement {
  const { island: i, locked, offline, unread, activeTasks: act, overdueTasks: od } = state;
  const row = h('div', 'row');
  if (locked) { row.append(svg(ICON.lock, 15, 'lock')); row.append(i.show_clock ? clockEl() : h('span', 'muted', 'Terkunci')); return row; }
  if (i.show_clock) { row.append(svg(ICON.clock, 19), h('span', 'sep'), clockEl()); }
  const auto = i.behavior === 'auto';
  if (i.show_task_indicator) {
    row.append(h('span', `dot ${dotKind()}`.trim()));
    if (auto && act > 0) row.append(h('span', 'seg', `${act} task`));
    if (auto && od > 0) row.append(h('span', 'seg bad', `${od} terlambat`));
  }
  if (unread > 0) row.append(i.show_notification_count && auto ? h('span', 'notif', unread > 99 ? '99+' : String(unread)) : h('span', 'notif bare'));
  if (offline) row.append(h('span', 'dot ring'));
  if (!i.show_clock && row.childElementCount === 0) row.append(h('span', 'muted', 'Workspace'));
  return row;
}

// ---------- expanded ----------
function expandedView(): HTMLElement {
  const { locked, offline, unread, nextDue, activeTasks: act, overdueTasks: od, inReview, revision, people, peopleMore } = state;
  const x = h('div', 'xp');

  const left = h('div', 'xl');
  left.append(locked ? svg(ICON.lock, 20, 'lock') : svg(ICON.clock, 24), clockEl(), h('span', 'date', dateText()));
  if (offline) left.append(h('span', 'pill', 'Offline'));

  const mid = h('div', 'xm');
  if (locked) {
    const t = h('div', 'title'); t.append(svg(ICON.lock, 18, 'lock'), h('span', '', 'Terkunci'));
    mid.append(t, h('div', 'sub', 'Klik untuk membuka kunci Workspace'));
  } else {
    const chips = h('div', 'chips');
    const chip = (act_: string, label: string, n = 0) => { const b = h('button', 'chip'); b.type = 'button'; b.dataset.act = act_; b.append(h('span', '', label)); if (n > 0) b.append(h('span', 'n', n > 99 ? '99+' : String(n))); return b; };
    chips.append(chip('home', 'Dashboard'), chip('tasks', 'Task'), chip('notifications', 'Notifikasi', unread));
    const title = h('div', 'title'); title.append(h('span', `dot ${dotKind()}`.trim()), h('span', '', act > 0 ? `${act} Task Aktif` : 'Tidak ada task aktif'));
    const parts = [od > 0 ? `${od} Terlambat` : '', inReview > 0 ? `${inReview} Review` : '', revision > 0 ? `${revision} Revisi` : ''].filter(Boolean);
    mid.append(chips, title, h('div', 'sub', parts.length ? parts.join(' • ') : act > 0 ? 'Semua sesuai jadwal' : 'Semua beres'));
    if (people.length > 0 || nextDue) {
      const row = h('div', 'people'); const stack = h('div', 'stack');
      if (people.length > 0) {
        stack.append(h('span', 'teamic')); stack.firstElementChild?.append(svg(ICON.people, 15));
        people.forEach((p) => { const a = h('span', 'av', p); a.style.background = avColor(p); stack.append(a); });
        if (peopleMore > 0) stack.append(h('span', 'avmore', `+${peopleMore}`));
      }
      const due = h('span', 'due'); if (nextDue) { due.append('Deadline ', h('b', '', fmtDue(nextDue))); }
      row.append(stack, due); mid.append(row);
    }
  }

  const right = h('div', locked ? 'xr locked' : 'xr');
  const open = h('button', 'openbtn'); open.type = 'button'; open.dataset.act = 'open'; open.title = 'Buka Workspace'; open.setAttribute('aria-label', 'Buka Workspace'); open.append(svg(ICON.arrow, 16));
  const zone = h('button', `drop${dragging ? ' over' : ''}${dropMsg ? ` ${dropMsg.kind}` : ''}`); zone.type = 'button'; zone.dataset.act = 'pick';
  zone.setAttribute('aria-label', 'Lampirkan file: seret file ke sini atau klik untuk memilih');
  zone.append(svg(ICON.drop, 22));
  zone.append(h('span', '', dropMsg ? dropMsg.text : dragging ? 'Lepas untuk melampirkan' : 'Seret file ke sini'));
  if (!dropMsg && !dragging) zone.append(h('span', 'muted', 'atau klik · tempel link'));
  right.append(open, zone);

  x.append(left, h('span', 'sep'), mid, h('span', 'sep'), right);
  return x;
}

// ---------- layout / animation ----------
const isOpen = () => dragging || (state.island.expand_on_hover && hover) || pinned || focused;

function measure(): { w: number; h: number } {
  const t = el.style.transition; const w0 = el.style.width; const h0 = el.style.height;
  el.style.transition = 'none'; el.style.width = 'max-content'; el.style.height = 'auto';
  const r = el.getBoundingClientRect();
  const out = { w: Math.ceil(r.width), h: Math.ceil(r.height) };
  el.style.width = w0; el.style.height = h0; void el.offsetWidth; el.style.transition = t;
  return out;
}

function render() {
  const open = isOpen();
  el.classList.toggle('open', open);
  el.classList.toggle('noanim', !animated());
  rendering = true;
  el.replaceChildren(open ? expandedView() : compactRow());
  queueMicrotask(() => { rendering = false; });
  const { w, h: hh } = measure();
  const tk = ++token;
  const winW = w + PAD_W; const winH = hh + PAD_H;
  const grow = w > curW || hh > curH || curW === 0;
  const setBox = () => { el.style.width = `${w}px`; el.style.height = `${hh}px`; };
  if (grow || !animated()) {
    // Grow: enlarge the transparent window first, then animate the capsule into it.
    invoke('island_resize', { width: winW, height: winH }).catch(() => {}).finally(() => { if (tk === token) requestAnimationFrame(setBox); });
  } else {
    // Shrink: animate the capsule first, then shrink the window once the transition is done.
    setBox();
    window.setTimeout(() => { if (tk === token) invoke('island_resize', { width: winW, height: winH }).catch(() => {}); }, 400);
  }
  curW = w; curH = hh;
  announce();
}

function announce() {
  const { activeTasks: a, overdueTasks: o, unread, locked, offline } = state;
  const msg = locked ? 'Workspace terkunci' : `${a} task aktif, ${o} terlambat, ${unread} notifikasi baru${offline ? ', offline' : ''}`;
  el.title = msg; el.setAttribute('aria-label', `Buka Workspace. ${msg}`);
  if (msg !== lastLive) { lastLive = msg; live.textContent = msg; }
}

// Only the clock text changes each minute: no relayout, no API call (PRD FR-06).
function tickClock() {
  const txt = clockText();
  el.querySelectorAll('.clk').forEach((n) => { if (n.textContent !== txt) n.textContent = txt; });
  window.setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
}

const signature = () => JSON.stringify([state.activeTasks, state.overdueTasks, state.inReview, state.revision, state.unread, state.locked, state.offline, state.nextDue, state.lastUpdated, state.people, state.peopleMore, state.island]);
function setState(s: Partial<S>) {
  const before = signature();
  state = { ...state, ...s, island: { ...state.island, ...(s.island ?? {}) } };
  if (signature() !== before) render();
}

// ---------- drop zone (files via native drag-drop, links via paste) ----------
const errText = (e: unknown) => (typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)) || 'Gagal';
function flash(text: string, kind: 'ok' | 'err') {
  dropMsg = { text, kind }; render();
  window.clearTimeout(dropTimer);
  dropTimer = window.setTimeout(() => { dropMsg = null; render(); }, 3200);
}
async function attach(paths: string[], link: string | null) {
  if (state.locked) { invoke('panel_open', {}).catch(() => {}); return; }
  try {
    const r = await invoke<{ files: number; link: boolean; skipped: number }>('island_drop', { paths, link });
    const bits = [r.files ? `${r.files} file` : '', r.link ? 'link' : ''].filter(Boolean).join(' + ');
    flash(`${bits} siap — pilih task`, 'ok');
  } catch (e) { flash(errText(e), 'err'); }
}
async function pickFile() {
  if (state.locked) { invoke('panel_open', {}).catch(() => {}); return; }
  try { const f = await invoke<{ path: string } | null>('pick_file'); if (f) await attach([f.path], null); } catch (e) { flash(errText(e), 'err'); }
}
listen<{ paths: string[] }>('tauri://drag-enter', () => { dragging = true; render(); });
listen('tauri://drag-leave', () => { dragging = false; render(); });
listen<{ paths: string[] }>('tauri://drag-drop', (e) => { dragging = false; void attach(e.payload?.paths ?? [], null); });
window.addEventListener('paste', (e) => {
  const t = e.clipboardData?.getData('text/plain')?.trim() ?? '';
  if (/^https?:\/\/\S+$/i.test(t)) { e.preventDefault(); void attach([], t); }
});

// ---------- interaction ----------
const setHover = (v: boolean) => {
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(() => { if (hover !== v) { hover = v; render(); } }, v ? 140 : 320);
};
el.addEventListener('mouseenter', () => setHover(true));
el.addEventListener('mouseleave', () => setHover(false));
// focusin/focusout so tabbing from the capsule to its chips keeps it expanded; ignore the blur caused by our own re-render.
el.addEventListener('focusin', () => { if (!focused) { focused = true; render(); } });
el.addEventListener('focusout', (e) => { if (!rendering && focused && !el.contains(e.relatedTarget as Node | null)) { focused = false; render(); } });
el.addEventListener('contextmenu', (e) => { e.preventDefault(); pinned = !pinned; render(); });

function doAct(a: string) {
  if (a === 'pick') void pickFile();
  else if (a === 'open') invoke('panel_open', {}).catch(() => {});
  else invoke('panel_open', { view: a }).catch(() => {});
}
let down: { x: number; y: number } | null = null; let dragged = false; let downAct: string | null = null;
el.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  down = { x: e.screenX, y: e.screenY }; dragged = false;
  downAct = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act ?? null;
});
window.addEventListener('mousemove', (e) => {
  if (!down || dragged || downAct) return; // buttons never start a window drag
  if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 4) { dragged = true; down = null; invoke('bubble_start_drag').catch(() => {}); }
});
window.addEventListener('mouseup', () => {
  if (down && !dragged) { if (downAct) doAct(downAct); else invoke('bubble_toggle').catch(() => {}); }
  down = null; downAct = null;
});
el.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if ((e.key === 'Enter' || e.key === ' ') && t === el) { e.preventDefault(); invoke('bubble_toggle').catch(() => {}); }
  else if ((e.key === 'Enter' || e.key === ' ') && t.dataset.act) { e.preventDefault(); doAct(t.dataset.act); }
  if (e.key === 'Escape') { pinned = false; el.blur(); }
});
reduceMotion?.addEventListener?.('change', () => render());

// ---------- boot ----------
render();
document.fonts?.ready.then(() => render()).catch(() => {}); // metrics change once fonts load: re-measure so nothing is clipped
invoke<S>('bubble_state').then(setState).catch(() => {});
listen<S>('bubble-state', (e) => setState(e.payload));
window.setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
