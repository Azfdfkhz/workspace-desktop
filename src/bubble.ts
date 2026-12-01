// Dynamic Island (vanilla TS on purpose: always alive, no React). PRD FR-03..FR-08 + design "glass island".
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { createCenter } from './island/center';

type IslandCfg = {
  behavior: 'auto' | 'compact'; show_clock: boolean; show_task_indicator: boolean; show_notification_count: boolean;
  animation_enabled: boolean; expand_on_hover: boolean; clock_24h: boolean;
  display_mode: 'island' | 'bubble'; always_on_top: boolean; auto_collapse: boolean; auto_collapse_delay: number;
  opacity: number; expanded_width: number; expanded_height: number;
  stealth: boolean;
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
  island: { behavior: 'auto', show_clock: true, show_task_indicator: true, show_notification_count: true, animation_enabled: true, expand_on_hover: true, clock_24h: true,
    display_mode: 'island', always_on_top: true, auto_collapse: true, auto_collapse_delay: 20, opacity: 1, expanded_width: 580, expanded_height: 540, stealth: false },
};
let hover = false; let pinned = false; let focused = false; let dragging = false;
let alertMsg: { text: string; kind: 'bad' | 'info' } | null = null; let alertTimer: number | undefined; let lastMode = '';
let centerOpen = false; let collapseTimer: number | undefined; let pointerInside = false;
let dropMsg: { text: string; kind: 'ok' | 'err' } | null = null; let dropTimer: number | undefined;
let curW = 0; let curH = 0; let winW = 0; let winH = 0; let token = 0; let rendering = false; let booted = false;
let hoverTimer: number | undefined; let shrinkTimer: number | undefined; let lastLive = '';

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
const AV_COLORS = ['#7A9CD4', '#8ECFA8', '#D09080', '#A898D8', '#C8A878'];
const avColor = (i: string) => AV_COLORS[[...i].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length];

// ---------- compact ----------
const isBubble = () => state.island.display_mode === 'bubble';

// Floating Bubble (PRD FR-031): a round button with the clock, a status dot and the notification count.
function bubbleRow(): HTMLElement {
  const { locked, offline, unread, island: i } = state;
  const row = h('div', 'row bmrow');
  if (locked) { row.append(svg(ICON.lock, 20, 'lock')); return row; }
  if (i.show_clock) row.append(clockEl()); else row.append(svg(ICON.clock, 22));
  row.append(h('span', `dot bmdot ${offline ? 'ring' : dotKind()}`.trim()));
  if (unread > 0) row.append(h('span', 'notif', unread > 99 ? '99+' : String(unread)));
  return row;
}

// Short alert pill (like Ripple's quick alerts): a new notification or a newly overdue task.
function alertRow(): HTMLElement {
  const row = h('div', 'row');
  row.append(h('span', `dot ${alertMsg!.kind === 'bad' ? 'bad' : ''}`.trim()), h('span', 'seg', alertMsg!.text));
  return row;
}
function raiseAlert(text: string, kind: 'bad' | 'info') {
  if (centerOpen || state.locked || isBubble()) return;
  alertMsg = { text, kind };
  window.clearTimeout(alertTimer);
  alertTimer = window.setTimeout(() => { alertMsg = null; render(); }, 5000);
}

function compactRow(): HTMLElement {
  if (isBubble()) return bubbleRow();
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
  const open = h('button', 'openbtn'); open.type = 'button'; open.dataset.act = 'open'; open.title = 'Buka Aplikasi'; open.setAttribute('aria-label', 'Buka Aplikasi'); open.append(svg(ICON.arrow, 16));
  const zone = h('button', `drop${dragging ? ' over' : ''}${dropMsg ? ` ${dropMsg.kind}` : ''}`); zone.type = 'button'; zone.dataset.act = 'pick';
  zone.setAttribute('aria-label', 'Lampirkan file: seret file ke sini atau klik untuk memilih');
  zone.append(svg(ICON.drop, 22));
  zone.append(h('span', '', dropMsg ? dropMsg.text : dragging ? 'Lepas untuk melampirkan' : 'Seret file ke sini'));
  if (!dropMsg && !dragging) zone.append(h('span', 'muted', 'atau klik · tempel link'));
  right.append(open, zone);

  x.append(left, h('span', 'sep'), mid, h('span', 'sep'), right);
  return x;
}

// ---------- task center (PRD v2: expanded island with 3 tabs) ----------
const center = createCenter({
  close: () => closeCenter(),
  openApp: (view, id) => { invoke('panel_open', { view, id }).catch(() => {}); closeCenter(); },
  clock24: () => state.island.clock_24h,
  clockText: () => clockText(),
  unread: () => state.unread,
  resize: () => { if (centerOpen) render(); },
});
function openCenter() {
  if (state.locked) { invoke('bubble_toggle').catch(() => {}); return; } // locked: bring up the unlock screen
  centerOpen = true; hover = false; pinned = false;
  if (!el.contains(center.root)) el.replaceChildren(center.root);
  center.show();
  invoke('island_focus').catch(() => {});
}
function closeCenter() {
  if (!centerOpen) return;
  centerOpen = false; focused = false; window.clearTimeout(collapseTimer);
  (document.activeElement as HTMLElement | null)?.blur?.();
  center.hide(); render();
}
// Auto-collapse (FR-008/FR-035): only while the pointer is away. Never while a drag, upload, save, dialog,
// or a file-drop screen is active (the user may be fetching a file from another window).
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
// The hover preview has a fixed width: measuring a grid with max-content gave a too-narrow capsule in WebKitGTK.
const PEEK_W = 584 + 22 + 20 + 3;
const isOpen = () => !isBubble() && (dragging || (state.island.expand_on_hover && hover) || pinned || focused);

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
  const maxH = Math.max(320, window.screen.availHeight - 80 - PAD_H);
  // Width/height follow the open screen (per-tab sizes), capped by the user's size settings and the monitor.
  const t = center.size(Math.min(c.expanded_width, maxW), Math.min(c.expanded_height, maxH));
  // Hysteresis: ignore tiny subpixel/jitter height changes while content loads, so the capsule doesn't twitch.
  if (lastMode === 'center' && t.w === curW && Math.abs(t.h - curH) < 12) return { w: curW, h: curH };
  return t;
}

function render() {
  const mode: 'center' | 'peek' | 'compact' = centerOpen && !state.locked ? 'center' : isOpen() ? 'peek' : 'compact';
  const alerting = mode === 'compact' && !isBubble() && !!alertMsg && !state.locked;
  el.classList.toggle('stealth', state.island.stealth && mode === 'compact' && !alerting && !state.locked);
  el.classList.toggle('al-bad', alerting && alertMsg!.kind === 'bad');
  el.classList.toggle('al-info', alerting && alertMsg!.kind === 'info');
  el.classList.toggle('od', mode !== 'center' && state.overdueTasks > 0 && !state.locked);
  el.classList.toggle('open', mode === 'peek');
  el.classList.toggle('center', mode === 'center');
  el.classList.toggle('bm', mode === 'compact' && isBubble());
  el.classList.toggle('noanim', !animated());
  el.style.setProperty('--op', String(Math.min(1, Math.max(0.4, state.island.opacity))));
  rendering = true;
  if (mode === 'center') { if (!el.contains(center.root)) el.replaceChildren(center.root); center.refreshChrome(); }
  else el.replaceChildren(mode === 'peek' ? expandedView() : alerting ? alertRow() : compactRow());
  queueMicrotask(() => { rendering = false; });
  const { w, h: hh } = mode === 'center' ? centerBox() : mode === 'peek' ? measure(PEEK_W) : measure();
  const tW = w + PAD_W; const tH = hh + PAD_H;
  if (lastMode === mode && w === curW && hh === curH && winW === tW && winH === tH) { announce(mode === 'center'); return; }
  lastMode = mode;
  const tk = ++token;
  window.clearTimeout(shrinkTimer);
  const needW = Math.max(winW, tW); const needH = Math.max(winH, tH);
  const setBox = () => { el.style.width = `${w}px`; el.style.height = `${hh}px`; };
  const resizeWin = (rw: number, rh: number) =>
    invoke<{ width?: number; height?: number }>('island_resize', { width: rw, height: rh })
      .then((res) => {
        if (tk === token && res?.width && res?.height) { winW = res.width; winH = res.height; }
      })
      .catch(() => {});
  // The window never shrinks before the capsule transition ends, so nothing is clipped mid-animation.
  const finish = () => {
    shrinkTimer = window.setTimeout(() => {
      if (tk !== token || (winW <= tW && winH <= tH)) return;
      winW = tW; winH = tH;
      void resizeWin(tW, tH);
    }, animated() ? 460 : 30);
  };
  if (needW > winW || needH > winH || winW === 0) {
    winW = needW; winH = needH;
    void resizeWin(needW, needH).finally(() => {
      if (tk === token) requestAnimationFrame(() => { setBox(); finish(); });
    });
  } else { setBox(); finish(); }
  curW = w; curH = hh;
  announce(mode === 'center');
}

function announce(inCenter: boolean) {
  const { activeTasks: a, overdueTasks: o, unread, locked, offline } = state;
  const msg = locked ? 'Workspace terkunci' : `${a} task aktif, ${o} terlambat, ${unread} notifikasi baru${offline ? ', offline' : ''}`;
  if (inCenter) { el.removeAttribute('title'); el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Pusat tugas Workspace'); }
  else { el.removeAttribute('title'); el.setAttribute('role', 'button'); el.setAttribute('aria-label', `Perbesar island. ${msg}`); }
  if (msg !== lastLive) { lastLive = msg; live.textContent = msg; }
}

// Only the clock text changes each minute: no relayout, no API call (PRD FR-06).
function tickClock() {
  const txt = clockText();
  el.querySelectorAll('.clk').forEach((n) => { if (n.textContent !== txt) n.textContent = txt; });
  window.setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
}

const signature = () => JSON.stringify([centerOpen, state.activeTasks, state.overdueTasks, state.inReview, state.revision, state.unread, state.locked, state.offline, state.nextDue, state.lastUpdated, state.people, state.peopleMore, state.island]);
function setState(s: Partial<S>) {
  const before = signature();
  const prev = { unread: state.unread, overdue: state.overdueTasks, ready: state.phase === 'ready' };
  state = { ...state, ...s, island: { ...state.island, ...(s.island ?? {}) } };
  if (prev.ready && !state.locked) {
    if (state.overdueTasks > prev.overdue) raiseAlert(`${state.overdueTasks} tugas terlambat`, 'bad');
    else if (state.unread > prev.unread) raiseAlert(`${state.unread} notifikasi baru`, 'info');
  }
  if (state.locked && centerOpen) { centerOpen = false; center.hide(); }
  if (booted && signature() !== before) render();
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
listen<{ paths: string[] }>('tauri://drag-enter', () => { if (centerOpen) center.setDragOver(true); else { dragging = true; render(); } });
listen('tauri://drag-leave', () => { if (centerOpen) center.setDragOver(false); else { dragging = false; render(); } });
listen<{ paths: string[] }>('tauri://drag-drop', (e) => {
  const paths = e.payload?.paths ?? [];
  if (centerOpen) { center.setDragOver(false); void center.drop(paths); return; }
  dragging = false; void attach(paths, null);
});
window.addEventListener('paste', (e) => {
  // Inside the center a focused text field keeps its normal paste behaviour.
  if (centerOpen && (e.target as HTMLElement | null)?.closest?.('input,textarea,select')) return;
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
window.addEventListener('blur', () => { if (centerOpen && !center.busy()) closeCenter(); });
// focusin/focusout so tabbing from the capsule to its chips keeps it expanded; ignore the blur caused by our own re-render.
el.addEventListener('focusin', () => { if (!focused) { focused = true; render(); } });
el.addEventListener('focusout', (e) => { if (!rendering && focused && !el.contains(e.relatedTarget as Node | null)) { focused = false; render(); } });
el.addEventListener('contextmenu', (e) => {
  const t = e.target as HTMLElement;
  if (centerOpen && t.closest('input,textarea')) return; // keep the native copy/paste menu in text fields
  e.preventDefault(); if (centerOpen || isBubble()) return; pinned = !pinned; render();
});

function doAct(a: string) {
  if (a === 'pick') void pickFile();
  else if (a === 'open') invoke('panel_open', {}).catch(() => {});
  else invoke('panel_open', { view: a }).catch(() => {});
}
let down: { x: number; y: number } | null = null; let dragged = false; let downAct: string | null = null;
el.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  const tgt = e.target as HTMLElement;
  if (centerOpen) { down = null; return; } // the center is plain UI; nothing here moves the window
  down = { x: e.screenX, y: e.screenY }; dragged = false;
  downAct = tgt.closest<HTMLElement>('[data-act]')?.dataset.act ?? null;
});
// The island is pinned at the top center: no window dragging. A press that wanders off is not a click.
window.addEventListener('mousemove', (e) => {
  if (!down || dragged || downAct) return;
  if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 6) { dragged = true; down = null; }
});
window.addEventListener('mouseup', () => {
  if (centerOpen) { down = null; downAct = null; return; }
  // A plain click only enlarges the island; the main app opens through "Buka Aplikasi" (PRD FR-003/FR-004).
  if (down && !dragged) { if (downAct) doAct(downAct); else openCenter(); }
  down = null; downAct = null;
});
el.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (centerOpen) { if (e.key === 'Escape') { e.preventDefault(); if (!center.back()) closeCenter(); } return; }
  if ((e.key === 'Enter' || e.key === ' ') && t === el) { e.preventDefault(); openCenter(); }
  else if ((e.key === 'Enter' || e.key === ' ') && t.dataset.act) { e.preventDefault(); doAct(t.dataset.act); }
  if (e.key === 'Escape') { pinned = false; el.blur(); }
});
reduceMotion?.addEventListener?.('change', () => render());

// ---------- boot ----------
listen<S>('bubble-state', (e) => setState(e.payload));
listen<{ action: 'toggle' | 'expand' | 'collapse' | 'quick_create' }>('island-shortcut', (e) => {
  const act = e.payload?.action;
  if (act === 'collapse') {
    hover = false; pinned = false; focused = false;
    closeCenter();
    render();
    return;
  }
  if (state.locked) {
    if (act === 'quick_create') raiseAlert('Workspace terkunci', 'bad');
    else { pinned = act === 'expand' ? true : !pinned; }
    render();
    return;
  }
  if (act === 'toggle') {
    if (centerOpen) closeCenter(); else openCenter();
  } else if (act === 'expand') {
    if (!centerOpen) openCenter();
  } else if (act === 'quick_create') {
    if (!centerOpen) openCenter();
    center.openNew();
  }
});
const fontsReady = Promise.race([
  document.fonts?.ready.catch(() => {}) ?? Promise.resolve(),
  new Promise<void>((r) => window.setTimeout(r, 600)),
]);
Promise.all([
  invoke<S>('bubble_state').then((s) => setState(s)).catch(() => {}),
  fontsReady,
]).finally(() => {
  booted = true;
  render();
});
window.setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
