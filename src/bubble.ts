// Dynamic Island (vanilla TS on purpose: always alive, no React). PRD FR-03..FR-08.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type IslandCfg = {
  behavior: 'auto' | 'compact'; show_clock: boolean; show_task_indicator: boolean; show_notification_count: boolean;
  animation_enabled: boolean; expand_on_hover: boolean; clock_24h: boolean;
};
type S = {
  locked: boolean; offline: boolean; unread: number; phase: string;
  activeTasks: number; overdueTasks: number; inReview: number; revision: number;
  nextDue: string | null; lastUpdated: number | null; island: IslandCfg;
};

const el = document.getElementById('bubble') as HTMLDivElement;
const live = document.getElementById('live') as HTMLDivElement;
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
// Window = capsule + padding declared in bubble.html (8px sides, 4px top, 12px bottom).
const PAD_W = 16; const PAD_H = 16;

let state: S = {
  locked: false, offline: false, unread: 0, phase: 'locked', activeTasks: 0, overdueTasks: 0, inReview: 0, revision: 0,
  nextDue: null, lastUpdated: null,
  island: { behavior: 'auto', show_clock: true, show_task_indicator: true, show_notification_count: true, animation_enabled: true, expand_on_hover: true, clock_24h: true },
};
let hover = false; let pinned = false; let focused = false;
let curW = 0; let curH = 0; let token = 0;
let hoverTimer: number | undefined; let lastLive = '';

// ---------- helpers ----------
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n;
}
const animated = () => state.island.animation_enabled && !reduceMotion?.matches;
const hhmm = (d: Date, h24 = true) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: h24 ? 'h23' : 'h12' }).format(d);
const clockText = () => hhmm(new Date(), state.island.clock_24h);

function fmtDue(iso: string): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '—';
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(d) - start(new Date())) / 86400000);
  const t = hhmm(d, state.island.clock_24h);
  if (days === 0) return `Hari ini ${t}`;
  if (days === 1) return `Besok ${t}`;
  return `${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} ${t}`;
}
function lockIcon(): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'lock'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<rect x="3" y="7" width="10" height="7" rx="2" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/>';
  return s;
}
const clockEl = () => h('span', 'clk', clockText());

// ---------- content ----------
// Task and notification indicators are separate on purpose (PRD FR-05): different meaning, different look.
function compactRow(): HTMLElement {
  const { island: i, locked, offline, unread, activeTasks: act, overdueTasks: od } = state;
  const row = h('div', 'row');
  if (locked) { row.append(lockIcon()); row.append(i.show_clock ? clockEl() : h('span', 'muted', 'Terkunci')); return row; }
  if (i.show_clock) row.append(clockEl());
  const auto = i.behavior === 'auto';
  if (i.show_task_indicator && (act > 0 || od > 0)) {
    if (i.show_clock) row.append(h('span', 'sep'));
    if (auto) {
      const seg = h('span', 'seg'); seg.append(h('span', 'dot'), h('span', '', `${act} task`)); row.append(seg);
      if (od > 0) { const o = h('span', 'seg bad'); o.append(h('span', 'dot bad'), h('span', '', `${od} terlambat`)); row.append(o); }
    } else row.append(h('span', od > 0 ? 'dot bad' : 'dot'));
  }
  if (unread > 0) row.append(i.show_notification_count && auto ? h('span', 'notif', unread > 99 ? '99+' : String(unread)) : h('span', 'notif bare'));
  if (offline) row.append(h('span', 'dot ring'));
  if (!i.show_clock && row.childElementCount === 0) row.append(h('span', 'muted', 'Workspace'));
  return row;
}

function expandedView(): HTMLElement[] {
  const { locked, offline, unread, lastUpdated, nextDue, activeTasks, overdueTasks, inReview, revision } = state;
  const top = h('div', 'row top');
  const left = h('div', 'row'); left.style.height = 'auto';
  if (locked) left.append(lockIcon());
  left.append(clockEl());
  top.append(left, h('span', 'muted', locked ? 'Terkunci' : offline ? 'Offline' : 'Online'));
  const lines = h('div', 'lines');
  if (locked) { lines.append(h('div', 'line', 'Klik untuk membuka kunci Workspace')); return [top, lines]; }
  const grid = h('div', 'grid');
  const cell = (n: number, l: string, bad = false) => { const c = h('div', bad && n > 0 ? 'cell bad' : 'cell'); c.append(h('b', '', String(n)), h('span', '', l)); return c; };
  grid.append(cell(activeTasks, 'Aktif'), cell(overdueTasks, 'Terlambat', true), cell(inReview, 'Review'), cell(revision, 'Revisi'));
  const line = (k: string, v: string) => { const r = h('div', 'line'); r.append(h('span', '', k), h('b', '', v)); return r; };
  if (nextDue) lines.append(line('Deadline terdekat', fmtDue(nextDue)));
  lines.append(line('Notifikasi', unread > 0 ? `${unread} baru` : 'Tidak ada baru'));
  lines.append(line(offline ? 'Data terakhir' : 'Diperbarui', lastUpdated ? hhmm(new Date(lastUpdated * 1000), state.island.clock_24h) : '—'));
  return [top, grid, lines];
}

// ---------- layout / animation ----------
const isOpen = () => (state.island.expand_on_hover && hover) || pinned || focused;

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
  el.replaceChildren(...(open ? expandedView() : [compactRow()]));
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
    window.setTimeout(() => { if (tk === token) invoke('island_resize', { width: winW, height: winH }).catch(() => {}); }, 380);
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

const signature = () => JSON.stringify([state.activeTasks, state.overdueTasks, state.inReview, state.revision, state.unread, state.locked, state.offline, state.nextDue, state.lastUpdated, state.island]);
function setState(s: Partial<S>) {
  const before = signature();
  state = { ...state, ...s, island: { ...state.island, ...(s.island ?? {}) } };
  if (signature() !== before) render();
}

// ---------- interaction ----------
const setHover = (v: boolean) => {
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(() => { if (hover !== v) { hover = v; render(); } }, v ? 140 : 320);
};
el.addEventListener('mouseenter', () => setHover(true));
el.addEventListener('mouseleave', () => setHover(false));
el.addEventListener('focus', () => { focused = true; render(); });
el.addEventListener('blur', () => { focused = false; render(); });
el.addEventListener('contextmenu', (e) => { e.preventDefault(); pinned = !pinned; render(); });

let down: { x: number; y: number } | null = null; let dragged = false;
el.addEventListener('mousedown', (e) => { if (e.button === 0) { down = { x: e.screenX, y: e.screenY }; dragged = false; } });
window.addEventListener('mousemove', (e) => {
  if (!down || dragged) return;
  if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 4) { dragged = true; down = null; invoke('bubble_start_drag').catch(() => {}); }
});
window.addEventListener('mouseup', () => { if (down && !dragged) invoke('bubble_toggle').catch(() => {}); down = null; });
el.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); invoke('bubble_toggle').catch(() => {}); }
  if (e.key === 'Escape') { pinned = false; el.blur(); }
});
reduceMotion?.addEventListener?.('change', () => render());

// ---------- boot ----------
render();
invoke<S>('bubble_state').then(setState).catch(() => {});
listen<S>('bubble-state', (e) => setState(e.payload));
window.setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
