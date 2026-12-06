// Expanded Dynamic Island = "Task Control Center" (PRD v2): tabs Tugas / Tugas Baru / Aktivitas.
// Vanilla TS on purpose (the island window is always alive; no React there). The root element is built once and
// re-attached on every expand, so drafts (new-task form, attachments) survive a collapse.
import { listen } from '@tauri-apps/api/event';
import { ipc, errMsg, toErr, type Me, type Priority, type TaskDetail, type TaskSummary } from '../lib/ipc';
import { h, ico, ICON, avatar, fmtDue, fmtSize, relTime, isHttpUrl } from './dom';
import {
  ACTIVE, ACTIVITY_FILTERS, DONE, MANUAL_STATUS, PRIORITY_TEXT, STATUS_MARK, STATUS_TEXT, api, isStartable,
  type Activity, type Meta, type SheetList, type SheetPreview,
} from './model';
import { TABS, bagiTugas, inputToIso, isoToInput, ringkas, type Tab as TugasTab } from './tugas';
import './center.css';

export type CenterHost = {
  /** Collapse back to the compact island. */
  close(): void;
  /** Open the main app (only ever via the explicit button, PRD FR-004). */
  openApp(view?: string, id?: string): void;
  clock24(): boolean;
  clockText(): string;
  unread(): number;
  /** Content height changed: ask the island to resize the window (rAF-debounced by the center). */
  resize(): void;
  /** Upload tracker changed (drives the island's upload / error pills while the center is collapsed). */
  upload(s: UploadSummary): void;
  /** Something the user sent finished (submission or Drive file): the island shows a short confirmation pill. */
  sent(info: { title: string; caption: string; taskId?: string }): void;
};
export type UploadSummary = { running: boolean; label: string; pct: number; failed: boolean; failText: string };
export type Center = {
  root: HTMLElement;
  show(): void;
  openNew(): void;
  hide(): void;
  /** Update clock / counters without touching the content. */
  refreshChrome(): void;
  /** Native file drop. Returns true when the center consumed it. */
  drop(paths: string[]): Promise<boolean>;
  /** Ctrl+V of a URL outside a text field. Returns true when consumed. */
  paste(link: string): boolean;
  setDragOver(v: boolean): void;
  /** Escape: step back inside the center. Returns false when already at the top level (caller collapses). */
  back(): boolean;
  /** Preferred panel size: width per tab, height follows the content (like Ripple's per-tab sizes), both capped. */
  size(maxW: number, maxH: number): { w: number; h: number };
  /** True while a drag, upload, save or native dialog is in progress (auto-collapse / blur must wait). */
  busy(): boolean;
  /** Files / link dropped on the island: open "Kirim ke" (task or Drive folder). */
  startSend(files: { path: string; name: string; size: number }[], link: string | null): void;
  /** Open a task's detail screen (from the hover preview or a status pill). */
  openTask(id: string): void;
  /** Retry the failed upload(s). */
  retryFailed(): void;
  /** Drop finished / failed upload cards (island pill dismissed). */
  clearUploads(): void;
};

type Tab = 'tasks' | 'new' | 'activity';
type Filter = 'mine' | 'all' | 'review';
type View = { kind: 'list' } | { kind: 'detail'; id: string } | { kind: 'submit' } | { kind: 'send' } | { kind: 'edit'; id: string };
type Att = { path: string; name: string; size: number; version_id?: string };
type SendS = {
  files: Att[]; link: string; taskId: string;
  tasks: TaskSummary[] | null; tasksErr: string | null; detail: TaskDetail | null; err: string | null;
};
type Upl = {
  id: number; kind: 'task'; label: string; dest: string; taskId?: string; paths: string[]; sizes: Record<string, number>;
  pct: number; state: 'running' | 'done' | 'fail'; err: string; cancelled: boolean; versions: Record<string, string>; run: () => void;
  okTitle: string; okCaption: string;
};
type Sub = { task: TaskDetail; files: Att[]; link: string; message: string; confirm: boolean; busy: boolean; err: string | null };

const MAX_ATT = 10;
const STALE_MS = 60_000;
const PRIOS: Priority[] = ['low', 'medium', 'high', 'urgent'];

export function createCenter(host: CenterHost): Center {
  let tab: Tab = 'tasks';
  let me: Me | null = null;
  let dialogOpen = false;
  let dragging = false;
  let saving = false;
  let toastTimer: number | undefined;
  const progress: Record<string, number> = {};
  const isMgr = () => !!me && me.role !== 'member';

  // ------------------------------------------------------------------ chrome
  const root = h('div', 'cx');
  const head = h('div', 'cx-head');
  const clk = h('span', 'clk cx-clk', host.clockText());
  const tabs = h('div', 'cx-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Menu island');
  const tabBtns = new Map<Tab, HTMLButtonElement>();
  const tabCount = h('span', 'n');
  const TAB_DEF: [Tab, string][] = [['tasks', 'Tugas'], ['new', 'Tugas Baru'], ['activity', 'Aktivitas']];
  TAB_DEF.forEach(([t, label], i) => {
    const b = h('button', 'cx-tab');
    b.type = 'button';
    b.id = `cx-tab-${t}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'cx-panel');
    b.append(h('span', '', label));
    if (t === 'tasks') b.append(tabCount);
    b.addEventListener('click', () => setTab(t));
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = TAB_DEF[(i + (e.key === 'ArrowRight' ? 1 : TAB_DEF.length - 1)) % TAB_DEF.length]![0];
      setTab(next);
      tabBtns.get(next)?.focus();
    });
    tabBtns.set(t, b);
    tabs.append(b);
  });
  const bell = h('button', 'cx-ibtn');
  bell.type = 'button';
  bell.title = 'Notifikasi (buka aplikasi)';
  bell.setAttribute('aria-label', 'Notifikasi');
  const bellN = h('span', 'cx-bn');
  bell.append(ico('<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>', 17), bellN);
  bell.addEventListener('click', () => host.openApp('notifications'));
  const openBtn = h('button', 'cx-open');
  openBtn.type = 'button';
  openBtn.append(h('span', '', 'Buka Aplikasi'), ico(ICON.arrow, 14));
  openBtn.addEventListener('click', () => host.openApp());
  const collapse = h('button', 'cx-ibtn');
  collapse.type = 'button';
  collapse.title = 'Ciutkan (Esc)';
  collapse.setAttribute('aria-label', 'Ciutkan island');
  collapse.append(ico(ICON.up, 17));
  collapse.addEventListener('click', () => host.close());
  head.append(clk, tabs, h('div', 'cx-grip'), bell, openBtn, collapse);

  const body = h('div', 'cx-body');
  body.id = 'cx-panel';
  body.setAttribute('role', 'tabpanel');
  const toastEl = h('div', 'cx-toast');
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  root.append(head, body, toastEl);

  function toast(text: string, kind: 'ok' | 'err' | 'info' = 'info') {
    toastEl.textContent = text;
    toastEl.className = `cx-toast on ${kind}`;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toastEl.className = 'cx-toast'; }, kind === 'err' ? 5200 : 3200);
  }
  const errBox = (msg: string, retry?: () => void) => {
    const b = h('div', 'cx-err');
    b.setAttribute('role', 'alert');
    b.append(h('span', '', `⚠ ${msg}`));
    if (retry) { const r = h('button', 'cx-link', 'Coba lagi'); r.type = 'button'; r.addEventListener('click', retry); b.append(r); }
    return b;
  };
  const badge = (cls: string, text: string) => h('span', `cx-b ${cls}`, text);
  const statusBadge = (s: TaskSummary['status']) => badge(`st-${s}`, `${STATUS_MARK[s]} ${STATUS_TEXT[s]}`);
  const prioBadge = (p: Priority) => badge(`pr-${p}`, `${p === 'urgent' ? '!! ' : p === 'high' ? '! ' : ''}${PRIORITY_TEXT[p]}`);
  const btn = (label: string, cls = '', onClick?: () => void) => {
    const b = h('button', `cx-btn ${cls}`.trim(), label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };
  const keepScroll = (fn: () => void) => { const st = body.scrollTop; fn(); body.scrollTop = st; };

  // Content host: every screen goes through mount() so we can (a) play the direction-aware slide between tabs and
  // (b) watch the natural content height, which drives the panel height.
  let slideDir = 0;
  let sizeTimer = 0;
  let roH = 0; let lastScreen = ''; let lastMountedScreen = '';
  // Only react to REAL height changes of the content. Width-only changes come from our own panel resize/transition
  // and used to re-trigger measuring in the middle of the animation (the "jump on click" glitch).
  const ro = new ResizeObserver((entries) => {
    const hgt = Math.round(entries[0]?.contentRect.height ?? 0);
    if (Math.abs(hgt - roH) < 8) return;
    roH = hgt;
    window.clearTimeout(sizeTimer);
    sizeTimer = window.setTimeout(() => host.resize(), 160);
  });
  function mount(el: HTMLElement) {
    // Animate only when the SCREEN changes (tab / list / detail / submit), never when the same screen is re-rendered.
    const screen = `${tab}:${(view as { kind: string }).kind}:${(view as { id?: string }).id ?? ''}`;
    if (screen !== lastScreen) {
      lastScreen = screen;
      el.classList.remove('enter', 'in-l', 'in-r');
      el.classList.add(slideDir > 0 ? 'in-r' : slideDir < 0 ? 'in-l' : 'enter');
      el.addEventListener('animationend', () => el.classList.remove('enter', 'in-l', 'in-r'), { once: true });
    } else el.classList.remove('enter', 'in-l', 'in-r');
    slideDir = 0;
    // Same screen re-rendered (state refresh, a click): carry the caret/selection of a focused text field over to its
    // twin in the new DOM, otherwise typing is interrupted and the field blinks out ("click glitch").
    const prev = document.activeElement as (HTMLInputElement | HTMLTextAreaElement | null);
    let keep: { sel: string; idx: number; a: number | null; b: number | null } | null = null;
    if (prev && body.contains(prev) && /^(INPUT|TEXTAREA)$/.test(prev.tagName) && screen === lastMountedScreen) {
      const sel = `${prev.tagName.toLowerCase()}${prev.className ? '.' + String(prev.className).trim().split(/\s+/).join('.') : ''}`;
      try { keep = { sel, idx: Array.from(body.querySelectorAll(sel)).indexOf(prev), a: prev.selectionStart, b: prev.selectionEnd }; } catch { keep = null; }
    }
    lastMountedScreen = screen;
    body.replaceChildren(el);
    if (keep && keep.idx >= 0) {
      const twin = body.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(keep.sel)[keep.idx];
      if (twin) { twin.focus({ preventScroll: true }); try { if (keep.a !== null && keep.b !== null) twin.setSelectionRange(keep.a, keep.b); } catch { /* type without selection */ } }
    }
    ro.disconnect();
    roH = Math.round(el.offsetHeight);
    ro.observe(el);
    host.resize();
  }

  const TAB_IDX: Record<Tab, number> = { tasks: 0, new: 1, activity: 2 };
  function setTab(t: Tab) {
    if (tab === t) return;
    slideDir = TAB_IDX[t] - TAB_IDX[tab];
    tab = t;
    render();
  }
  const stepTab = (d: number) => {
    const n = TAB_IDX[tab] + d;
    if (n < 0 || n > 2) return;
    const t = (Object.keys(TAB_IDX) as Tab[]).find((k) => TAB_IDX[k] === n)!;
    if (t === 'new' && me && !isMgr()) { stepTab(d + (d > 0 ? 1 : -1)); return; }
    setTab(t);
    tabBtns.get(t)?.focus({ preventScroll: true });
  };
  // Tab navigation like Ripple: arrow keys (outside text fields) and a horizontal wheel / trackpad swipe.
  root.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('input,textarea,select') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { if (t.closest('[role="tab"]')) return; e.preventDefault(); stepTab(e.key === 'ArrowRight' ? 1 : -1); }
  });
  let wheelAt = 0;
  body.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) < 28 || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.4 || Date.now() - wheelAt < 450) return;
    wheelAt = Date.now();
    stepTab(e.deltaX > 0 ? 1 : -1);
  }, { passive: true });

  function loadMe() {
    ipc.getPhase().then((r) => { me = r.me; refreshChrome(); render(); }).catch(() => {});
  }

  function refreshChrome() {
    clk.textContent = host.clockText();
    const u = host.unread();
    bellN.textContent = u > 99 ? '99+' : String(u);
    bellN.style.display = u > 0 ? '' : 'none';
    const newBtn = tabBtns.get('new'); if (newBtn) newBtn.style.display = me && !isMgr() ? 'none' : '';   // only Leader / Management create tasks (like the web)
    const open = me?.stats.open ?? 0;
    tabCount.textContent = open > 99 ? '99+' : String(open);
    tabCount.style.display = open > 0 ? '' : 'none';
  }

  function render() {
    tabBtns.forEach((b, t) => {
      b.setAttribute('aria-selected', String(t === tab));
      b.tabIndex = t === tab ? 0 : -1;
    });
    body.setAttribute('aria-labelledby', `cx-tab-${tab}`);
    if (tab === 'tasks') renderTasks();
    else if (tab === 'new') renderNew();
    else renderActivity();
  }

  // ------------------------------------------------------------------ tab: Tugas
  let filter: Filter = 'mine';
  let tugasTab: TugasTab = 'hari-ini';   // same tabs as the web "Tugas Saya"
  let allStatus = '';                     // status chip of "Semua tugas" (leader / management)
  let tasks: TaskSummary[] | null = null;
  let tasksErr: string | null = null;
  let tasksLoading = false;
  let tasksLoadedAt = 0;
  let tasksSeq = 0;
  let view: View = { kind: 'list' };
  const startingIds = new Set<string>();
  let zoneEl: HTMLElement | null = null;

  function loadTasks() {
    const my = ++tasksSeq;
    tasksLoading = true;
    tasksErr = null;
    if (tab === 'tasks' && view.kind === 'list') renderTasks();
    const [scope, status]: ['mine' | 'all', string] = filter === 'mine' ? ['mine', tugasTab === 'selesai' ? DONE : ACTIVE] : filter === 'review' ? ['all', 'in_review'] : ['all', ACTIVE];
    api.tasks(scope, status)
      .then((r) => { if (my === tasksSeq) { tasks = r.items; tasksLoadedAt = Date.now(); } })
      .catch((e) => { if (my === tasksSeq) tasksErr = errMsg(e); })
      .finally(() => { if (my === tasksSeq) { tasksLoading = false; if (tab === 'tasks' && view.kind === 'list') renderTasks(); } });
  }

  function renderTasks(): void {
    if (view.kind === 'detail') return renderDetail();
    if (view.kind === 'submit') return renderSubmit();
    if (view.kind === 'send') return renderSend();
    if (view.kind === 'edit') return renderEdit();
    keepScroll(() => {
      zoneEl = null;
      const wrap = h('div', 'cx-pane');
      const bar = h('div', 'cx-bar');
      if (isMgr()) {
        const seg = h('div', 'cx-seg');
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', 'Filter tugas');
        ([['mine', 'Tugas saya'], ['all', 'Semua tugas'], ['review', 'Perlu review']] as [Filter, string][]).forEach(([f, l]) => {
          const b = h('button', 'cx-segb', l);
          b.type = 'button';
          b.setAttribute('aria-pressed', String(filter === f));
          b.addEventListener('click', () => { if (filter !== f) { filter = f; tasks = null; loadTasks(); } });
          seg.append(b);
        });
        bar.append(seg);
      } else {
        bar.append(h('span', 'cx-h', 'Tugas saya'));
      }
      bar.append(h('span', 'cx-sp'), refreshBtn(loadTasks, tasksLoading));
      wrap.append(bar);
      if (tasksErr) wrap.append(errBox(tasksErr, loadTasks));
      if (!tasks) {
        if (tasksLoading) wrap.append(h('p', 'cx-empty', 'Memuat tugas…'));
      } else if (filter === 'mine') {
        // Tabs + summary exactly like the web "Tugas Saya".
        const chips = h('div', 'cx-chips cx-tabs2');
        chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Filter waktu');
        TABS.forEach((t) => {
          const b = h('button', 'cx-chip', t.label); b.type = 'button'; b.setAttribute('aria-pressed', String(tugasTab === t.key));
          b.addEventListener('click', () => {
            if (tugasTab === t.key) return;
            const reload = (t.key === 'selesai') !== (tugasTab === 'selesai');
            tugasTab = t.key;
            if (reload) { tasks = null; loadTasks(); } else renderTasks();
          });
          chips.append(b);
        });
        wrap.append(chips);
        if (tugasTab !== 'selesai') {
          const r = ringkas(tasks);
          const sum = h('dl', 'cx-sum');
          ([['aktif', 'Aktif', ''], ['telat', 'Terlambat', 'bad'], ['revisi', 'Perlu revisi', 'warn'], ['review', 'Menunggu review', 'info']] as const).forEach(([k, l, c]) => {
            const d = h('div', `cx-sumi${r[k] && c ? ` ${c}` : ''}`);
            d.append(h('dd', '', String(r[k])), h('dt', '', l));
            sum.append(d);
          });
          wrap.append(sum);
        }
        const doing = tasks.filter((t) => t.status === 'in_progress');
        const sections = bagiTugas(tasks, tugasTab).map((b) => ({ ...b, items: tugasTab === 'selesai' ? b.items : b.items.filter((t) => t.status !== 'in_progress') }));
        const queueN = sections.reduce((n, b) => n + b.items.length, 0);
        const cols = h('div', tugasTab === 'selesai' ? 'cx-list' : 'cx-cols');
        const left = h('section', 'cx-col');
        left.setAttribute('aria-label', 'Daftar tugas');
        if (tugasTab !== 'selesai') left.append(h('h3', 'cx-ch', `Daftar Tugas (${queueN})`));
        if (queueN === 0) {
          left.append(h('p', 'cx-empty small', tasksLoading ? 'Memuat…' : tugasTab === 'selesai' ? 'Belum ada tugas yang selesai.' : 'Tidak ada tugas di tab ini.'));
          if (tugasTab !== 'selesai' && tugasTab !== 'semua' && tasks.filter((t) => t.status !== 'in_progress').length > 0) {
            const l = h('button', 'cx-link', 'Lihat semua tugas aktif →'); l.type = 'button'; l.addEventListener('click', () => { tugasTab = 'semua'; renderTasks(); }); left.append(l);
          }
        }
        sections.forEach((b) => {
          if (sections.length > 1 && b.items.length) left.append(h('h4', 'cx-sh', b.judul));
          b.items.forEach((t) => left.append(card(t)));
        });
        cols.append(left);
        if (tugasTab !== 'selesai') {
          const zone = h('section', 'cx-col cx-zone');
          zone.setAttribute('aria-label', 'Dikerjakan. Seret kartu tugas ke sini untuk memulai.');
          zone.append(h('h3', 'cx-ch', `Dikerjakan (${doing.length})`));
          if (doing.length === 0) {
            const hint = h('div', 'cx-zhint');
            hint.append(ico(ICON.drop, 22), h('span', '', 'Seret kartu tugas ke sini untuk memulai'));
            zone.append(hint);
          }
          doing.sort(byUrgency).forEach((t) => zone.append(card(t)));
          zoneEl = zone;
          cols.append(zone);
        }
        wrap.append(cols);
      } else {
        let list = tasks;
        if (filter === 'all') {
          const chips = h('div', 'cx-chips cx-tabs2');
          chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Filter status');
          ([['', 'Semua'], ['todo', 'To do'], ['in_progress', 'Dikerjakan'], ['in_review', 'Direview'], ['revision', 'Revisi']] as [string, string][]).forEach(([v, l]) => {
            const b = h('button', 'cx-chip', l); b.type = 'button'; b.setAttribute('aria-pressed', String(allStatus === v));
            b.addEventListener('click', () => { allStatus = v; renderTasks(); });
            chips.append(b);
          });
          wrap.append(chips);
          if (allStatus) list = tasks.filter((t) => (allStatus === 'todo' ? t.status === 'todo' || t.status === 'not_started' : t.status === allStatus));
        }
        const box = h('div', 'cx-list');
        if (list.length === 0) box.append(h('p', 'cx-empty', filter === 'review' ? 'Tidak ada hasil yang perlu direview.' : 'Tidak ada tugas yang cocok.'));
        list.slice().sort(byUrgency).forEach((t) => box.append(card(t)));
        wrap.append(box);
      }
      mount(wrap);
    });
  }

  const byUrgency = (a: TaskSummary, b: TaskSummary) =>
    Number(b.overdue) - Number(a.overdue) || (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999');

  function refreshBtn(onClick: () => void, spinning: boolean) {
    const b = h('button', `cx-ibtn sm${spinning ? ' spin' : ''}`);
    b.type = 'button';
    b.title = 'Muat ulang';
    b.setAttribute('aria-label', 'Muat ulang');
    b.append(ico(ICON.refresh, 15));
    b.addEventListener('click', onClick);
    return b;
  }

  function card(t: TaskSummary): HTMLElement {
    const startable = isStartable(t.status);
    const c = h('div', `cx-card${t.overdue ? ' od' : ''}${startable ? ' drag' : ''}${startingIds.has(t.id) ? ' wait' : ''}`);
    c.tabIndex = 0;
    c.setAttribute('role', 'button');
    c.setAttribute('aria-label', `${t.title}. ${STATUS_TEXT[t.status]}. ${t.overdue ? 'Terlambat. ' : ''}Buka detail`);
    c.dataset.id = t.id;
    c.append(h('div', 'cx-ct', t.title));
    const meta = h('div', 'cx-cm');
    meta.append(statusBadge(t.status), prioBadge(t.priority));
    c.append(meta);
    c.append(h('div', `cx-due${t.overdue ? ' bad' : ''}`, `${t.overdue ? '⚠ Terlambat · ' : '⏰ '}${fmtDue(t.due_at, host.clock24())}`));
    const who = h('div', 'cx-who');
    t.assignees.slice(0, 3).forEach((a) => who.append(avatar(a.display_name, a.user_id)));
    const names = t.assignees.map((a) => a.display_name).join(', ');
    who.append(h('span', 'cx-wt', `PIC: ${names || '—'}${t.project ? ` · ${t.project.name}` : ''}`));
    c.append(who);
    if (t.progress && t.progress.total > 0) c.append(progressBar(t.progress.done, t.progress.total));
    if (startable) {
      const b = btn('▶ Mulai', 'sm ghost', () => { void startTask(t.id); });
      b.setAttribute('aria-label', `Mulai tugas ${t.title}`);
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      c.append(b);
    }
    c.addEventListener('keydown', (e) => {
      if (e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetail(t.id); }
    });
    bindDrag(c, t);
    return c;
  }

  function progressBar(done: number, total: number) {
    const w = h('div', 'cx-prog');
    w.setAttribute('role', 'progressbar');
    w.setAttribute('aria-valuemin', '0');
    w.setAttribute('aria-valuemax', String(total));
    w.setAttribute('aria-valuenow', String(done));
    w.setAttribute('aria-label', `Progress ${done} dari ${total}`);
    const f = h('i');
    f.style.width = `${Math.round((done / total) * 100)}%`;
    w.append(f, h('span', '', `${done}/${total}`));
    return w;
  }

  /** Pointer-based drag (HTML5 DnD is unreliable once Tauri's native file drop handler is on). */
  function bindDrag(c: HTMLElement, t: TaskSummary) {
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      const sx = e.clientX; const sy = e.clientY;
      let moved = false; let ghost: HTMLElement | null = null;
      const startable = isStartable(t.status);
      try { c.setPointerCapture(e.pointerId); } catch { /* not fatal */ }
      const inZone = (x: number, y: number) => {
        if (!zoneEl) return false;
        const r = zoneEl.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      };
      const end = () => {
        c.removeEventListener('pointermove', move);
        c.removeEventListener('pointerup', up);
        c.removeEventListener('pointercancel', cancel);
        ghost?.remove(); zoneEl?.classList.remove('over');
        dragging = false;
        try { c.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      };
      const move = (ev: PointerEvent) => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        moved = true;
        if (!startable) return;
        dragging = true;
        if (!ghost) {
          ghost = c.cloneNode(true) as HTMLElement;
          ghost.classList.add('ghost');
          ghost.style.width = `${c.offsetWidth}px`;
          root.append(ghost);
          c.classList.add('lifted');
        }
        const rr = root.getBoundingClientRect();
        ghost.style.transform = `translate(${ev.clientX - rr.left - c.offsetWidth / 2}px, ${ev.clientY - rr.top - 18}px)`;
        zoneEl?.classList.toggle('over', inZone(ev.clientX, ev.clientY));
      };
      const up = (ev: PointerEvent) => {
        const drop = moved && startable && inZone(ev.clientX, ev.clientY);
        const wasClick = !moved;
        c.classList.remove('lifted');
        end();
        if (wasClick) openDetail(t.id);
        else if (drop) void startTask(t.id);
        else if (moved && startable) toast('Lepaskan kartu di area "Sedang Dikerjakan" untuk memulai.', 'info');
      };
      const cancel = () => { c.classList.remove('lifted'); end(); };
      c.addEventListener('pointermove', move);
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', cancel);
    });
  }

  async function startTask(id: string) {
    const t = tasks?.find((x) => x.id === id);
    if (!t) return;
    if (!isStartable(t.status)) { toast(`Tugas "${STATUS_TEXT[t.status]}" tidak bisa dimulai.`, 'err'); return; }
    if (startingIds.has(id)) return;
    startingIds.add(id);
    if (view.kind === 'list' && tab === 'tasks') renderTasks();
    try {
      const r = await api.setStatus(id, 'in_progress');
      if (r.status !== 'in_progress') throw { code: 'conflict', message: 'Server tidak mengubah status tugas.' };
      t.status = 'in_progress';
      toast('Tugas dimulai. Waktu mulai dicatat.', 'ok');
      ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {});
      if (view.kind === 'detail' && view.id === id) loadDetail(id);
    } catch (e) {
      toast(errMsg(e), 'err'); // status stays as the server has it: a failed call never looks like success
    } finally {
      startingIds.delete(id);
      if (view.kind === 'list' && tab === 'tasks') renderTasks();
    }
  }

  // ---- detail
  let detail: TaskDetail | null = null;
  let detailErr: string | null = null;
  let detailLoading = false;
  let acting = false;
  let feedback = '';
  let commentDraft = '';
  let cancelArm = false;
  let delArm = false;
  let renameId: string | null = null;
  let newItem = '';

  function openDetail(id: string) {
    tab = 'tasks';
    view = { kind: 'detail', id };
    detail = null; detailErr = null; feedback = ''; commentDraft = ''; cancelArm = false; delArm = false; renameId = null; newItem = '';
    render();
    loadDetail(id);
  }
  function loadDetail(id: string) {
    detailLoading = true; detailErr = null;
    if (view.kind === 'detail') renderDetail();
    api.detail(id)
      .then((d) => { if (view.kind === 'detail' && view.id === id) detail = d; })
      .catch((e) => { if (view.kind === 'detail' && view.id === id) detailErr = errMsg(e); })
      .finally(() => { if (view.kind === 'detail' && view.id === id) { detailLoading = false; renderDetail(); } });
  }
  function toList(reload = false) {
    view = { kind: 'list' }; sub = null;
    if (reload || Date.now() - tasksLoadedAt > STALE_MS) loadTasks();
    render();
  }

  async function act(fn: () => Promise<unknown>, ok: string) {
    if (acting) return;
    acting = true;
    renderDetail();
    try {
      const r = await fn();
      // The change is saved; a Google Sheets failure is only a warning (same as the web).
      const w = (r as { sheet_warning?: string | null } | undefined)?.sheet_warning;
      if (w) toast(`${ok} Tetapi Spreadsheet belum diperbarui: ${w}`, 'err'); else toast(ok, 'ok'); tasksLoadedAt = 0; if (view.kind === 'detail') loadDetail(view.id); ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {}); }
    catch (e) { toast(errMsg(e), 'err'); }
    finally { acting = false; if (view.kind === 'detail') renderDetail(); }
  }

  function renderDetail(): void {
    if (view.kind !== 'detail') return;
    const id = view.id;
    keepScroll(() => {
      const wrap = h('div', 'cx-pane');
      const bar = h('div', 'cx-bar');
      const back = btn('← Tugas', 'sm ghost', () => toList());
      back.setAttribute('aria-label', 'Kembali ke daftar tugas');
      bar.append(back, h('span', 'cx-sp'), refreshBtn(() => loadDetail(id), detailLoading));
      wrap.append(bar);
      if (detailErr) wrap.append(errBox(detailErr, () => loadDetail(id)));
      const t = detail;
      if (!t) { if (detailLoading) wrap.append(h('p', 'cx-empty', 'Memuat detail…')); mount(wrap); return; }

      wrap.append(h('h2', 'cx-title', t.title));
      const meta = h('div', 'cx-cm');
      meta.append(statusBadge(t.status), prioBadge(t.priority));
      wrap.append(meta);
      const dl = h('dl', 'cx-dl');
      const row = (k: string, v: string, bad = false) => { dl.append(h('dt', '', k)); dl.append(h('dd', bad ? 'bad' : '', v)); };
      row('PIC', t.assignees.map((a) => a.display_name).join(', ') || '—');
      row('Deadline', `${t.overdue ? 'Terlambat · ' : ''}${fmtDue(t.due_at, host.clock24())}`, t.overdue);
      row('Prioritas', PRIORITY_TEXT[t.priority]);
      if (t.project) row('Project', t.project.name);
      if (t.start_at) row('Dimulai', fmtDue(t.start_at, host.clock24()));
      wrap.append(dl);
      if (t.description) wrap.append(h('p', 'cx-desc', t.description));

      // Checklist: assignee / leader toggle; only Leader / Management add, rename, delete (database rule, same as the web).
      const total = t.checklist.length; const done = t.checklist.filter((c) => c.done).length;
      if (total > 0 || isMgr()) {
        wrap.append(h('div', 'cx-lbl', total ? `Checklist (${done}/${total})` : 'Checklist'));
        if (total > 0) wrap.append(progressBar(done, total));
        const ul = h('div', 'cx-cl');
        t.checklist.forEach((c) => {
          const l = h('div', `cx-cli${c.done ? ' done' : ''}`);
          const cb = h('input'); cb.type = 'checkbox'; cb.checked = c.done; cb.disabled = acting; cb.setAttribute('aria-label', c.title);
          cb.addEventListener('change', () => {
            const want = cb.checked;
            void act(() => api.toggleItem(id, c.id, want), want ? 'Item ditandai selesai.' : 'Tanda selesai dibatalkan.');
          });
          l.append(cb);
          if (renameId === c.id) {
            const inp = h('input', 'cx-in'); inp.value = c.title; inp.maxLength = 300; inp.setAttribute('aria-label', 'Nama item checklist');
            const save = () => { const v = inp.value.trim(); renameId = null; if (!v || v === c.title) { renderDetail(); return; } void act(() => api.renameItem(id, c.id, v), 'Item diubah.'); };
            inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } else if (e.key === 'Escape') { e.stopPropagation(); renameId = null; renderDetail(); } });
            l.append(inp, btn('Simpan', 'sm pri', save));
            window.setTimeout(() => inp.focus(), 0);
          } else {
            l.append(h('span', 'cx-clt', c.title));
            if (isMgr()) {
              const ed = h('button', 'cx-ibtn sm'); ed.type = 'button'; ed.title = 'Ubah nama item'; ed.setAttribute('aria-label', `Ubah ${c.title}`); ed.textContent = '✎'; ed.disabled = acting;
              ed.addEventListener('click', () => { renameId = c.id; renderDetail(); });
              const rm = h('button', 'cx-ibtn sm'); rm.type = 'button'; rm.title = 'Hapus item'; rm.setAttribute('aria-label', `Hapus ${c.title}`); rm.append(ico(ICON.x, 14)); rm.disabled = acting;
              rm.addEventListener('click', () => { void act(() => api.deleteItem(id, c.id), 'Item dihapus.'); });
              l.append(ed, rm);
            }
          }
          ul.append(l);
        });
        wrap.append(ul);
        if (isMgr()) {
          const f = h('form', 'cx-row');
          const inp = h('input', 'cx-in'); inp.placeholder = 'Tambah langkah checklist…'; inp.maxLength = 300; inp.value = newItem; inp.setAttribute('aria-label', 'Item checklist baru');
          inp.addEventListener('input', () => { newItem = inp.value; });
          const add = btn('Tambah', 'sm'); add.type = 'submit'; add.disabled = acting;
          f.append(inp, add);
          f.addEventListener('submit', (e) => { e.preventDefault(); const v = newItem.trim(); if (!v) return; void act(async () => { await api.addItem(id, v); newItem = ''; }, 'Item ditambahkan.'); });
          wrap.append(f);
        }
      }

      if (t.latest_review) {
        const ok = t.latest_review.decision === 'approved';
        const bx = h('div', `cx-note ${ok ? 'ok' : 'warn'}`);
        bx.append(h('b', '', `${ok ? '✓ Disetujui' : '↻ Revisi diminta'} oleh ${t.latest_review.reviewer_name}`));
        if (t.latest_review.feedback) bx.append(h('p', '', t.latest_review.feedback));
        wrap.append(bx);
      }
      if (t.latest_submission) {
        const bx = h('div', 'cx-note');
        bx.append(h('b', '', `Submission #${t.latest_submission.number} · ${t.latest_submission.submitted_by_name} · ${relTime(t.latest_submission.submitted_at)}`));
        if (t.latest_submission.message) bx.append(h('p', '', t.latest_submission.message));
        t.latest_submission.attachments.forEach((a) => bx.append(h('p', 'cx-att-line', `${a.source_type === 'external_link' ? '🔗' : '📎'} ${a.file_name ?? a.external_url ?? 'lampiran'} ${fmtSize(a.file_size)}`)));
        wrap.append(bx);
      }

      // Review (leader / management; never your own submission) — same decision RPC as the web.
      if (t.can_review && t.status === 'in_review' && t.latest_submission) {
        const sid = t.latest_submission.id;
        const bx = h('div', 'cx-review');
        bx.append(h('b', '', `Review submission #${t.latest_submission.number}`));
        const ta = h('textarea', 'cx-in'); ta.rows = 2; ta.placeholder = 'Feedback (wajib untuk revisi)'; ta.value = feedback;
        ta.addEventListener('input', () => { feedback = ta.value; });
        const r = h('div', 'cx-row');
        const okB = btn('✓ Setujui', 'pri', () => { void act(() => api.review(id, sid, 'approved', feedback.trim()), 'Hasil disetujui. Tugas selesai.'); });
        const rvB = btn('↻ Minta revisi', '', () => { if (!feedback.trim()) { toast('Isi feedback untuk meminta revisi.', 'err'); ta.focus(); return; } void act(() => api.review(id, sid, 'revision_requested', feedback.trim()), 'Revisi diminta.'); });
        okB.disabled = rvB.disabled = acting;
        r.append(okB, rvB); bx.append(ta, r); wrap.append(bx);
      }

      const actions = h('div', 'cx-actions');
      if (t.allowed_status.includes('in_progress') && isStartable(t.status)) actions.append(btn(t.status === 'revision' ? '▶ Kerjakan Revisi' : '▶ Mulai Kerjakan', 'pri', () => { void act(async () => { const r = await api.setStatus(id, 'in_progress'); if (r.status !== 'in_progress') throw { code: 'conflict', message: 'Server tidak mengubah status tugas.' }; return r; }, 'Tugas dimulai. Waktu mulai dicatat.'); }));
      if (t.can_submit && (t.status === 'in_progress' || t.status === 'revision')) actions.append(btn(t.status === 'revision' ? '↻ Kirim Ulang' : '✔ Kirim untuk Review', 'pri', () => openSubmit(t)));
      if (t.can_revise_own) actions.append(btn('↻ Buka Revisi', '', () => { void act(() => api.reviseOwn(id), 'Revisi dibuka.'); }));
      actions.append(btn('Detail di aplikasi ↗', 'ghost', () => host.openApp('task', id)));
      if (acting) actions.querySelectorAll('button').forEach((b) => { (b as HTMLButtonElement).disabled = true; });
      wrap.append(actions);

      // Manual status change (leader / management), limited to what the server says is allowed.
      const manual = isMgr() ? MANUAL_STATUS.filter((s) => t.allowed_status.includes(s) && !(s === 'in_progress' && isStartable(t.status))) : [];
      if (manual.length) {
        const r = h('div', 'cx-row cx-stat');
        r.append(h('span', 'cx-hint', 'Ubah status:'));
        manual.forEach((s) => {
          const b = btn(s === 'cancelled' && cancelArm ? 'Klik lagi untuk membatalkan' : STATUS_TEXT[s], s === 'cancelled' && cancelArm ? 'sm danger' : 'sm', () => {
            if (s === 'cancelled' && !cancelArm) { cancelArm = true; renderDetail(); return; }   // two-step confirm (no native dialog in the island)
            cancelArm = false;
            void act(() => api.setStatus(id, s), `Status menjadi ${STATUS_TEXT[s]}.`);
          });
          b.disabled = acting; r.append(b);
        });
        wrap.append(r);
      }

      // Edit / archive / delete (Leader / Management; the database has the final say).
      if (isMgr()) {
        const r = h('div', 'cx-row cx-stat');
        r.append(btn('✎ Edit tugas', 'sm', () => openEdit(t)));
        r.append(btn('Arsipkan', 'sm', () => { void act(() => api.archive(id, true).then(() => { toList(true); }), 'Tugas diarsipkan.'); }));
        r.append(btn(delArm ? 'Klik lagi untuk menghapus permanen' : 'Hapus', delArm ? 'sm danger' : 'sm', () => {
          if (!delArm) { delArm = true; renderDetail(); return; }
          delArm = false;
          void act(() => api.deleteTask(id).then(() => { toList(true); }), 'Tugas dihapus.');
        }));
        r.querySelectorAll('button').forEach((b) => { (b as HTMLButtonElement).disabled = acting; });
        wrap.append(r);
      }

      // Comments
      wrap.append(h('div', 'cx-lbl', `Komentar (${t.comments.length})`));
      const cm = h('div', 'cx-cms');
      if (!t.comments.length) cm.append(h('p', 'cx-empty small', 'Belum ada komentar.'));
      t.comments.forEach((c) => {
        const b = h('div', 'cx-cm1');
        b.append(avatar(c.author, c.author), (() => { const x = h('div', 'cx-ai'); const hd = h('div', 'cx-cmh'); hd.append(h('b', '', c.author), h('span', 'cx-time', relTime(c.created_at))); x.append(hd, h('p', 'cx-cmb', c.body)); return x; })());
        cm.append(b);
      });
      wrap.append(cm);
      const cf = h('form', 'cx-cmf');
      const cta = h('textarea', 'cx-in'); cta.rows = 2; cta.placeholder = 'Tulis komentar…'; cta.value = commentDraft; cta.maxLength = 5000; cta.setAttribute('aria-label', 'Komentar baru');
      cta.addEventListener('input', () => { commentDraft = cta.value; });
      cta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); cf.requestSubmit(); } });
      const send = btn('Kirim komentar', 'sm pri'); send.type = 'submit'; send.disabled = acting;
      cf.append(cta, send);
      cf.addEventListener('submit', (e) => {
        e.preventDefault();
        const body = commentDraft.trim();
        if (!body) { toast('Komentar kosong.', 'err'); return; }
        void act(async () => { await api.comment(id, body); commentDraft = ''; }, 'Komentar terkirim.');
      });
      wrap.append(cf);
      mount(wrap);
    });
  }

  // ---- edit task (same fields as the web "Edit": title, description, priority, deadline WIB, project, PIC)
  type EditS = { task: TaskDetail; title: string; desc: string; prio: Priority; due: string; project: string; pics: Set<string>; busy: boolean; err: string | null };
  let edit: EditS | null = null;
  let editMeta: Meta | null = null;
  function openEdit(t: TaskDetail) {
    edit = { task: t, title: t.title, desc: t.description ?? '', prio: t.priority, due: isoToInput(t.due_at), project: t.project?.id ?? '', pics: new Set(t.assignees.map((a) => a.user_id)), busy: false, err: null };
    view = { kind: 'edit', id: t.id };
    renderTasks();
    if (!editMeta) api.meta().then((m) => { editMeta = m; }).catch((e) => { if (edit) edit.err = errMsg(e); }).finally(() => { if (view.kind === 'edit') renderEdit(); });
  }
  function renderEdit(): void {
    const e = edit;
    if (!e || view.kind !== 'edit') { view = { kind: 'list' }; return renderTasks(); }
    keepScroll(() => {
      const wrap = h('form', 'cx-pane cx-form');
      wrap.noValidate = true;
      const bar = h('div', 'cx-bar');
      const back = btn('← Batal', 'sm ghost', () => { if (!e.busy) { view = { kind: 'detail', id: e.task.id }; renderTasks(); } });
      back.disabled = e.busy;
      bar.append(back, h('span', 'cx-h trunc', 'Edit tugas'));
      wrap.append(bar);
      if (e.err) wrap.append(errBox(e.err));
      const field = (label: string, el: HTMLElement, id: string) => { const w = h('div', 'cx-f'); const l = h('label', 'cx-lbl', label); l.htmlFor = id; el.id = id; w.append(l, el); return w; };
      const title = h('input', 'cx-in'); title.maxLength = 200; title.value = e.title; title.disabled = e.busy; title.addEventListener('input', () => { e.title = title.value; });
      const desc = h('textarea', 'cx-in'); desc.rows = 4; desc.value = e.desc; desc.disabled = e.busy; desc.addEventListener('input', () => { e.desc = desc.value; });
      const due = h('input', 'cx-in'); due.type = 'datetime-local'; due.value = e.due; due.disabled = e.busy; due.addEventListener('input', () => { e.due = due.value; });
      const prj = h('select', 'cx-in'); prj.append(opt('', 'Tanpa project')); (editMeta?.projects ?? []).forEach((p) => prj.append(opt(p.id, p.name)));
      if (e.task.project && !(editMeta?.projects ?? []).some((p) => p.id === e.task.project!.id)) prj.append(opt(e.task.project.id, e.task.project.name));
      prj.value = e.project; prj.disabled = e.busy; prj.addEventListener('change', () => { e.project = prj.value; });
      const prio = h('div', 'cx-prio'); prio.setAttribute('role', 'radiogroup'); prio.setAttribute('aria-label', 'Prioritas');
      PRIOS.forEach((p) => {
        const b = h('button', `cx-prb pr-${p}`, PRIORITY_TEXT[p]); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(e.prio === p)); b.disabled = e.busy;
        b.addEventListener('click', () => { e.prio = p; renderEdit(); });
        prio.append(b);
      });
      const pf = h('div', 'cx-f'); pf.append(h('div', 'cx-lbl', 'Prioritas'), prio);
      const g = h('div', 'cx-grid2'); g.append(field('Deadline (WIB)', due, 'ef-due'), field('Project', prj, 'ef-prj'));
      const pics = h('div', 'cx-pics');
      const members = editMeta?.members ?? e.task.assignees.map((a) => ({ user_id: a.user_id, display_name: a.display_name, email: '' }));
      members.forEach((m) => {
        const l = h('label', 'cx-pic'); const cb = h('input'); cb.type = 'checkbox'; cb.checked = e.pics.has(m.user_id); cb.disabled = e.busy;
        cb.addEventListener('change', () => { if (cb.checked) e.pics.add(m.user_id); else e.pics.delete(m.user_id); });
        const t = h('span', 'cx-ai'); t.append(h('span', 'cx-an', m.display_name), h('span', 'cx-as', m.email));
        l.append(cb, avatar(m.display_name, m.user_id), t); pics.append(l);
      });
      const picF = h('div', 'cx-f'); picF.append(h('div', 'cx-lbl', 'PIC · pilih satu atau lebih'), pics);
      const save = h('button', 'cx-btn pri wide'); save.type = 'submit'; save.textContent = e.busy ? 'Menyimpan…' : 'Simpan perubahan'; save.disabled = e.busy;
      wrap.append(field('Judul *', title, 'ef-title'), field('Deskripsi / brief', desc, 'ef-desc'), pf, g, picF, save);
      wrap.addEventListener('submit', (ev) => { ev.preventDefault(); void saveEdit(e); });
      mount(wrap);
    });
  }
  async function saveEdit(e: EditS) {
    if (e.busy) return;
    const title = e.title.trim();
    if (!title) { e.err = 'Judul wajib diisi'; renderEdit(); return; }
    let dueIso: string | null = null;
    if (e.due) { dueIso = inputToIso(e.due); if (!dueIso) { e.err = 'Format deadline tidak valid'; renderEdit(); return; } }
    e.busy = true; e.err = null; renderEdit();
    const id = e.task.id; let warn: string | null = null;
    try {
      const r1 = await api.updateTask(id, { title, description: e.desc.trim() || null, priority: e.prio, due_at: dueIso, project_id: e.project || null });
      warn = r1.sheet_warning ?? null;
      const before = [...e.task.assignees.map((a) => a.user_id)].sort().join(',');
      if ([...e.pics].sort().join(',') !== before) { const r2 = await api.setAssignees(id, [...e.pics]); warn = warn ?? r2.sheet_warning ?? null; }
      toast(warn ? `Perubahan tersimpan, tetapi Spreadsheet belum diperbarui: ${warn}` : 'Perubahan disimpan.', warn ? 'err' : 'ok');
      tasksLoadedAt = 0; edit = null;
      openDetail(id);
    } catch (x) { e.busy = false; e.err = `${errMsg(x)} — perubahan belum tersimpan sepenuhnya. Muat ulang detail untuk melihat kondisi terbaru.`; renderEdit(); }
  }

  // ---- submit work (Alur B)
  let sub: Sub | null = null;

  function openSubmit(t: TaskDetail) {
    sub = { task: t, files: [], link: '', message: '', confirm: false, busy: false, err: null };
    view = { kind: 'submit' };
    renderTasks();
  }

  function addFiles(list: Att[], target: Att[], max = MAX_ATT): number {
    let n = 0;
    for (const f of list) {
      if (target.some((x) => x.path === f.path)) continue;
      if (target.length >= max) { toast(`Maksimal ${max} lampiran.`, 'err'); break; }
      target.push(f); n++;
    }
    return n;
  }

  async function pickInto(target: Att[], after: () => void) {
    dialogOpen = true;
    try {
      const f = await ipc.pickFile();
      if (f) { addFiles([f], target); after(); }
    } catch (e) { toast(errMsg(e), 'err'); }
    finally { dialogOpen = false; }
  }

  function attRow(f: Att, onRemove: (() => void) | null): HTMLElement {
    const r = h('div', 'cx-att');
    r.append(ico(ICON.file, 16));
    const info = h('div', 'cx-ai');
    info.append(h('span', 'cx-an', f.name), h('span', 'cx-as', fmtSize(f.size)));
    r.append(info);
    if (f.version_id) r.append(h('span', 'cx-ok', '✓ Terunggah'));
    else if (progress[f.path] !== undefined && (sub?.busy || saving)) {
      const p = h('div', 'cx-prog thin'); p.dataset.prog = f.path;
      const i = h('i'); i.style.width = `${progress[f.path]}%`; p.append(i); r.append(p);
    } else if (onRemove) {
      const x = h('button', 'cx-ibtn sm'); x.type = 'button'; x.title = `Hapus ${f.name}`; x.setAttribute('aria-label', `Hapus ${f.name}`);
      x.append(ico(ICON.x, 14)); x.addEventListener('click', onRemove); r.append(x);
    }
    return r;
  }

  function renderSubmit(): void {
    const s = sub;
    if (!s) { view = { kind: 'list' }; return renderTasks(); }
    keepScroll(() => {
      const wrap = h('div', 'cx-pane');
      const bar = h('div', 'cx-bar');
      const back = btn('← Kembali', 'sm ghost', () => { if (!s.busy) { view = { kind: 'detail', id: s.task.id }; renderTasks(); } });
      back.disabled = s.busy;
      bar.append(back, h('span', 'cx-h trunc', `${s.task.status === 'revision' ? 'Kirim ulang' : 'Kirim hasil'}: ${s.task.title}`));
      wrap.append(bar);
      if (s.err) wrap.append(errBox(s.err));

      const dz = h('button', 'cx-dz');
      dz.type = 'button';
      dz.disabled = s.busy;
      dz.append(ico(ICON.drop, 26), h('b', '', 'Seret file ke sini atau klik untuk memilih'), h('span', 'cx-dzs', 'atau tempel link dengan Ctrl + V · semua jenis file · tersimpan di Google Drive'));
      dz.addEventListener('click', () => { void pickInto(s.files, renderSubmit); });
      wrap.append(dz);

      const lblL = h('label', 'cx-lbl', 'Tautan hasil (opsional)'); lblL.htmlFor = 'cx-link';
      const link = h('input', 'cx-in'); link.id = 'cx-link'; link.type = 'url'; link.placeholder = 'https://…'; link.value = s.link; link.disabled = s.busy;
      link.addEventListener('input', () => { s.link = link.value; });
      wrap.append(lblL, link);

      const lblM = h('label', 'cx-lbl', 'Pesan untuk reviewer (opsional)'); lblM.htmlFor = 'cx-msg';
      const msg = h('textarea', 'cx-in'); msg.id = 'cx-msg'; msg.rows = 2; msg.value = s.message; msg.disabled = s.busy;
      msg.addEventListener('input', () => { s.message = msg.value; });
      wrap.append(lblM, msg);

      wrap.append(h('div', 'cx-lbl', `Lampiran yang akan dikirim (${s.files.length + (s.link.trim() ? 1 : 0)})`));
      const list = h('div', 'cx-atts');
      if (s.files.length === 0 && !s.link.trim()) list.append(h('p', 'cx-empty small', 'Belum ada lampiran.'));
      s.files.forEach((f) => list.append(attRow(f, () => { s.files = s.files.filter((x) => x !== f); renderSubmit(); })));
      if (s.link.trim()) {
        const r = h('div', 'cx-att'); r.append(ico(ICON.link, 16));
        const info = h('div', 'cx-ai'); info.append(h('span', 'cx-an', s.link.trim()), h('span', 'cx-as', isHttpUrl(s.link) ? 'Tautan' : 'Tautan tidak valid'));
        r.append(info); list.append(r);
      }
      wrap.append(list);

      const actions = h('div', 'cx-actions');
      if (!s.confirm) {
        const go = btn('Kirim untuk Review', 'pri', () => {
          if (s.link.trim() && !isHttpUrl(s.link)) { s.err = 'Tautan harus berupa URL http:// atau https:// yang valid.'; renderSubmit(); return; }
          if (s.files.length === 0 && !s.link.trim() && !s.message.trim()) { s.err = 'Tambahkan minimal satu file, tautan, atau pesan.'; renderSubmit(); return; }
          s.err = null; s.confirm = true; renderSubmit();
        });
        go.disabled = s.busy;
        actions.append(go);
      } else {
        const bx = h('div', 'cx-confirm');
        bx.setAttribute('role', 'alertdialog'); bx.setAttribute('aria-label', 'Konfirmasi pengiriman');
        bx.append(h('b', '', 'Kirim hasil untuk direview?'), h('p', '', `${s.files.length} file${s.link.trim() ? ' + 1 tautan' : ''} akan dikirim. Status tugas menjadi "Direview" setelah pengiriman berhasil.`));
        const r = h('div', 'cx-row');
        const yes = btn(s.busy ? 'Mengirim…' : 'Ya, ajukan', 'pri', () => { void sendSubmission(s); }); yes.disabled = s.busy;
        const no = btn('Periksa lagi', '', () => { s.confirm = false; renderSubmit(); }); no.disabled = s.busy;
        r.append(yes, no); bx.append(r); actions.append(bx);
      }
      wrap.append(actions);
      mount(wrap);
      if (!s.busy && s.confirm) (body.querySelector('.cx-confirm button') as HTMLButtonElement | null)?.focus();
    });
  }

  async function sendSubmission(s: Sub) {
    if (s.busy) return;
    s.busy = true; s.err = null; renderSubmit();
    try {
      // Uploads run one by one; finished ones keep their version_id so a retry never uploads twice.
      for (const f of s.files) {
        if (f.version_id) continue;
        const r = await ipc.uploadFile(s.task.id, f.path);
        f.version_id = r.version_id;
      }
      await api.submit({ task_id: s.task.id, message: s.message.trim() || undefined, link: s.link.trim() || undefined, version_ids: s.files.map((f) => f.version_id!).filter(Boolean) });
      s.busy = false;
      toast('Hasil terkirim. Status menjadi Direview.', 'ok');
      tasksLoadedAt = 0;
      ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {});
      toList(true);
    } catch (e) {
      s.busy = false; s.confirm = false;
      s.err = `${errMsg(e)} — hasil belum terkirim dan status tugas tidak berubah. Tekan "Kirim untuk Review" untuk mencoba lagi.`;
      if (sub === s && view.kind === 'submit') renderSubmit();
    }
  }

  // ------------------------------------------------------------------ tab: Tugas Baru
  // Same form as the web "Buat tugas" (leader / management only): title, description, checklist, priority, deadline,
  // project, one or more PIC, optional "Simpan ke Spreadsheet". Built once so a draft survives a collapse.
  type SheetS = { on: boolean; doc: string; tab: string; table: string; prev: SheetPreview | null; busy: boolean; seq: number };
  type Form = {
    pane: HTMLElement; title: HTMLInputElement; desc: HTMLTextAreaElement; checklist: HTMLTextAreaElement; due: HTMLInputElement;
    project: HTMLSelectElement; picBox: HTMLElement; picHint: HTMLElement; prio: Priority; prioBtns: HTMLButtonElement[];
    pics: Set<string>; sheetBox: HTMLElement; sheet: SheetS; err: HTMLElement; submit: HTMLButtonElement;
  };
  let form: Form | null = null;
  let meta: Meta | null = null;
  let metaState: 'idle' | 'loading' | 'done' = 'idle';
  let metaErr: string | null = null;
  let sheets: SheetList | null = null;
  let sheetsState: 'idle' | 'loading' | 'done' = 'idle';

  const opt = (v: string, t: string) => { const o = h('option', '', t); o.value = v; return o; };

  function buildForm(): Form {
    const pane = h('form', 'cx-pane cx-form');
    pane.noValidate = true;
    const err = h('div', 'cx-err'); err.style.display = 'none'; err.setAttribute('role', 'alert');
    const field = (label: string, el: HTMLElement, id: string, extra?: HTMLElement) => {
      const w = h('div', 'cx-f'); const l = h('label', 'cx-lbl', label); l.htmlFor = id; el.id = id; w.append(l, el); if (extra) w.append(extra); return w;
    };
    const title = h('input', 'cx-in'); title.maxLength = 200; title.placeholder = 'Apa yang harus dikerjakan?';
    const desc = h('textarea', 'cx-in'); desc.rows = 3; desc.placeholder = 'Tujuan, acuan, dan hasil yang diharapkan';
    const checklist = h('textarea', 'cx-in'); checklist.rows = 3; checklist.placeholder = 'Riset referensi\nBuat draf\nRevisi & kirim';
    const due = h('input', 'cx-in'); due.type = 'datetime-local';
    const project = h('select', 'cx-in'); project.append(opt('', 'Tanpa project'));

    const prioWrap = h('div', 'cx-prio'); prioWrap.setAttribute('role', 'radiogroup'); prioWrap.setAttribute('aria-label', 'Prioritas');
    const prioBtns: HTMLButtonElement[] = [];
    const f0 = { prio: 'medium' as Priority };
    PRIOS.forEach((p) => {
      const b = h('button', `cx-prb pr-${p}`, PRIORITY_TEXT[p]); b.type = 'button'; b.setAttribute('role', 'radio');
      b.addEventListener('click', () => { f0.prio = p; if (form) form.prio = p; prioBtns.forEach((x, i) => x.setAttribute('aria-checked', String(PRIOS[i] === p))); });
      prioBtns.push(b); prioWrap.append(b);
    });
    prioBtns.forEach((x, i) => x.setAttribute('aria-checked', String(PRIOS[i] === 'medium')));

    const picBox = h('div', 'cx-pics'); picBox.setAttribute('role', 'group'); picBox.setAttribute('aria-label', 'PIC');
    const picHint = h('span', 'cx-hint');
    const sheetBox = h('div', 'cx-sheet');
    const submit = h('button', 'cx-btn pri wide'); submit.type = 'submit'; submit.textContent = 'Simpan tugas';

    const g = h('div', 'cx-grid2');
    g.append(field('Deadline (WIB)', due, 'nf-due'), field('Project', project, 'nf-project'));
    const prioF = h('div', 'cx-f'); prioF.append(h('div', 'cx-lbl', 'Prioritas'), prioWrap);
    const picF = h('div', 'cx-f'); picF.append(h('div', 'cx-lbl', 'PIC · pilih satu atau lebih'), picBox, picHint);
    pane.append(err,
      field('Judul *', title, 'nf-title'),
      field('Deskripsi / brief', desc, 'nf-desc'),
      field('Checklist · satu langkah per baris (opsional)', checklist, 'nf-cek'),
      prioF, g, picF, sheetBox, submit);
    pane.addEventListener('submit', (e) => { e.preventDefault(); void saveTask(); });
    return { pane, title, desc, checklist, due, project, picBox, picHint, prio: f0.prio, prioBtns, pics: new Set(), sheetBox, sheet: { on: false, doc: '', tab: '', table: '', prev: null, busy: false, seq: 0 }, err, submit };
  }

  function formError(msg: string | null) {
    if (!form) return;
    form.err.style.display = msg ? '' : 'none';
    form.err.textContent = msg ? `⚠ ${msg}` : '';
  }

  function fillMeta() {
    if (!form) return;
    const f = form; const prev = f.project.value;
    f.project.replaceChildren(opt('', 'Tanpa project'));
    (meta?.projects ?? []).forEach((p) => f.project.append(opt(p.id, p.name)));
    f.project.value = [...f.project.options].some((o) => o.value === prev) ? prev : '';
    f.picBox.replaceChildren();
    const members = meta?.members ?? [];
    members.forEach((m) => {
      const l = h('label', 'cx-pic');
      const cb = h('input'); cb.type = 'checkbox'; cb.checked = f.pics.has(m.user_id);
      cb.addEventListener('change', () => { if (cb.checked) f.pics.add(m.user_id); else f.pics.delete(m.user_id); });
      const t = h('span', 'cx-ai'); t.append(h('span', 'cx-an', m.display_name), h('span', 'cx-as', m.email));
      l.append(cb, avatar(m.display_name, m.user_id), t);
      f.picBox.append(l);
    });
    f.picHint.textContent = metaState === 'loading' ? 'Memuat anggota…' : metaErr ? metaErr : members.length ? '' : 'Belum ada anggota aktif. Undang dari halaman Team di web.';
  }

  // ---- "Simpan ke Spreadsheet" card (same behaviour as the web SheetSyncCard)
  function paintSheet() {
    if (!form) return;
    const f = form; const st = f.sheet; const box = f.sheetBox;
    box.replaceChildren();
    const head = h('div', 'cx-sheet-h');
    const tx = h('div', 'cx-ai'); tx.append(h('b', '', 'Simpan ke Spreadsheet'), h('span', 'cx-hint', 'Tugas jadi satu baris di Google Sheets: deskripsi, PIC, deadline, status, dan link file ikut tercantum.'));
    const usable = !!sheets?.drive_connected && (sheets?.items.length ?? 0) > 0;
    const sw = h('input'); sw.type = 'checkbox'; sw.className = 'cx-sw'; sw.checked = st.on && usable; sw.disabled = !usable; sw.setAttribute('aria-label', 'Simpan juga ke Spreadsheet');
    sw.addEventListener('change', () => { st.on = sw.checked; st.tab = ''; st.table = ''; st.prev = null; if (st.on && !st.doc) st.doc = sheets?.items[0]?.id ?? ''; paintSheet(); if (st.on) loadPreview(); });
    head.append(tx, sw);
    box.append(head);
    if (sheetsState !== 'done') { box.append(h('p', 'cx-hint', 'Memuat daftar Spreadsheet…')); return; }
    if (!sheets?.drive_connected) { box.append(h('p', 'cx-hint', 'Google Drive belum terhubung. Minta Leader menghubungkannya di Settings web.')); return; }
    if (!sheets.items.length) { box.append(h('p', 'cx-hint', 'Belum ada Google Sheets di daftar Dokumen. Tambahkan dulu di web, lalu kembali ke sini.')); return; }
    if (!st.on) return;
    const sel = (label: string, id: string, items: [string, string][], value: string, onChange: (v: string) => void, disabled = false) => {
      const w = h('div', 'cx-f'); const l = h('label', 'cx-lbl', label); l.htmlFor = id;
      const s = h('select', 'cx-in'); s.id = id; items.forEach(([v, t]) => s.append(opt(v, t))); s.value = value; s.disabled = disabled;
      s.addEventListener('change', () => onChange(s.value)); w.append(l, s); return w;
    };
    box.append(sel('Spreadsheet', 'sh-doc', sheets.items.map((d) => [d.id, `${d.title} · ${d.doc_type}`]), st.doc, (v) => { st.doc = v; st.tab = ''; st.table = ''; st.prev = null; paintSheet(); loadPreview(); }));
    const p = st.prev;
    box.append(sel('Tab', 'sh-tab', p && p.ok ? p.tabs.map((t) => [t, t]) : [['', st.busy ? 'Memuat…' : '—']], st.tab, (v) => { st.tab = v; st.table = ''; paintSheet(); loadPreview(); }, !p || !p.ok));
    if (p && p.ok && p.tables.length > 1) box.append(sel('Tabel di tab ini', 'sh-table', p.tables.map((t) => [t, t]), st.table, (v) => { st.table = v; paintSheet(); loadPreview(); }));
    const stat = h('div', 'cx-hint'); stat.setAttribute('role', 'status'); stat.setAttribute('aria-live', 'polite');
    if (st.busy) stat.textContent = 'Memeriksa kolom di sheet…';
    else if (p && !p.ok) { stat.className = 'cx-err'; stat.textContent = `⚠ ${p.error}`; }
    else if (p && p.ok && !p.ready) { stat.className = 'cx-err'; stat.textContent = `⚠ ${p.note}`; }
    else if (p && p.ok) stat.textContent = `Kolom terdeteksi: ${p.recognized.join(', ')}. ${p.note}`;
    box.append(stat);
  }

  function loadPreview() {
    if (!form) return;
    const st = form.sheet; if (!st.on || !st.doc) return;
    const my = ++st.seq; st.busy = true; paintSheet();
    api.sheetPreview(st.doc, st.tab || undefined, st.table || undefined)
      .then((r) => { if (my === st.seq) { st.prev = r; if (r.ok) { st.tab = r.tab; st.table = r.table; } } })
      .catch((e) => { if (my === st.seq) st.prev = { ok: false, error: errMsg(e) }; })
      .finally(() => { if (my === st.seq) { st.busy = false; paintSheet(); } });
  }

  function loadFormData() {
    if (metaState === 'idle') {
      metaState = 'loading'; fillMeta();
      api.meta().then((m) => { meta = m; metaErr = null; }).catch((e) => { meta = null; metaErr = errMsg(e); })
        .finally(() => { metaState = 'done'; fillMeta(); });
    }
    if (sheetsState === 'idle') {
      sheetsState = 'loading'; paintSheet();
      api.sheets().then((r) => { sheets = r; }).catch(() => { sheets = { drive_connected: false, items: [] }; })
        .finally(() => { sheetsState = 'done'; if (form && !form.sheet.doc) form.sheet.doc = sheets?.items[0]?.id ?? ''; paintSheet(); });
    }
  }

  async function saveTask() {
    if (!form || !me || saving) return;
    const f = form;
    formError(null);
    const title = f.title.value.trim();
    if (!title) { formError('Judul wajib diisi'); f.title.focus(); return; }
    let dueIso: string | undefined;
    if (f.due.value) {
      const d = inputToIso(f.due.value);
      if (!d) { formError('Format deadline tidak valid'); f.due.focus(); return; }
      dueIso = d;
    }
    const sh = f.sheet;
    if (sh.on && (sh.busy || !sh.prev || !sh.prev.ok || !sh.prev.ready || !sh.doc || !sh.tab)) { formError('Perbaiki pilihan Spreadsheet, atau matikan tombolnya untuk menyimpan tanpa Spreadsheet.'); return; }
    const checklist = f.checklist.value.split('\n').map((x) => x.trim()).filter(Boolean);
    saving = true; f.submit.disabled = true; const label = f.submit.textContent; f.submit.textContent = 'Menyimpan…';
    try {
      const r = await api.createTask({
        title, description: f.desc.value.trim() || undefined, priority: f.prio, due_at: dueIso, project_id: f.project.value || undefined,
        assignee_ids: [...f.pics], checklist,
        sheet: sh.on ? { doc_id: sh.doc, tab: sh.tab, table: sh.table || undefined } : undefined,
      });
      toast(r.sheet_warning ? r.sheet_warning : 'Tugas disimpan.', r.sheet_warning ? 'err' : 'ok');
      f.title.value = ''; f.desc.value = ''; f.checklist.value = ''; f.due.value = ''; f.project.value = ''; f.pics.clear(); fillMeta();
      f.prio = 'medium'; f.prioBtns.forEach((x, i) => x.setAttribute('aria-checked', String(PRIOS[i] === 'medium')));
      f.sheet.on = false; f.sheet.prev = null; f.sheet.tab = ''; f.sheet.table = ''; paintSheet();
      tasksLoadedAt = 0; tasks = null;
      ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {});
      openDetail(r.id);
    } catch (e) {
      formError(`${errMsg(e)} — tugas belum tersimpan.`);
    } finally {
      saving = false; f.submit.disabled = false; f.submit.textContent = label;
    }
  }

  function renderNew() {
    if (!me) {
      loadMe();
      const w = h('div', 'cx-pane'); w.append(h('p', 'cx-empty', 'Memuat…')); mount(w); return;
    }
    if (!isMgr()) {
      // Same rule as the web: only Leader / Management create tasks.
      const w = h('div', 'cx-pane');
      w.append(h('p', 'cx-empty', 'Hanya Leader dan Management yang dapat membuat tugas. Minta Leader menambahkan tugas untukmu.'));
      mount(w); return;
    }
    if (!form) { form = buildForm(); fillMeta(); paintSheet(); }
    mount(form.pane);
    loadFormData();
  }

  // ------------------------------------------------------------------ tab: Aktivitas
  let actFilter = '';
  let acts: Activity[] = [];
  let actNext: string | null = null;
  let actErr: string | null = null;
  let actLoading = false;
  let actLoaded = false;
  let actSeq = 0;

  function loadActs(reset: boolean) {
    const my = ++actSeq;
    actLoading = true; actErr = null;
    if (reset) { acts = []; actNext = null; }
    if (tab === 'activity') renderActivity();
    api.activities(actFilter, reset ? null : actNext)
      .then((r) => { if (my !== actSeq) return; acts = reset ? r.items : [...acts, ...r.items]; actNext = r.next_cursor; actLoaded = true; })
      .catch((e) => { if (my === actSeq) actErr = toErr(e).code === 'not_found' ? 'Aktivitas belum tersedia di server workspace ini. Perbarui web app.' : errMsg(e); })
      .finally(() => { if (my === actSeq) { actLoading = false; if (tab === 'activity') renderActivity(); } });
  }

  function renderActivity() {
    if (!actLoaded && !actLoading && !actErr) { loadActs(true); return; }
    keepScroll(() => {
      const wrap = h('div', 'cx-pane');
      const bar = h('div', 'cx-bar');
      const chips = h('div', 'cx-chips');
      chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Filter aktivitas');
      ACTIVITY_FILTERS.forEach((f) => {
        const b = h('button', 'cx-chip', f.l); b.type = 'button'; b.setAttribute('aria-pressed', String(actFilter === f.v));
        b.addEventListener('click', () => { if (actFilter !== f.v) { actFilter = f.v; loadActs(true); } });
        chips.append(b);
      });
      bar.append(chips, refreshBtn(() => loadActs(true), actLoading));
      wrap.append(bar);
      if (actErr) wrap.append(errBox(actErr, () => loadActs(true)));
      const list = h('div', 'cx-acts');
      if (!actErr && acts.length === 0 && !actLoading) list.append(h('p', 'cx-empty', 'Belum ada aktivitas.'));
      acts.forEach((a) => list.append(actRow(a)));
      if (actLoading && acts.length === 0) list.append(h('p', 'cx-empty', 'Memuat aktivitas…'));
      wrap.append(list);
      if (actNext) { const m = btn(actLoading ? 'Memuat…' : 'Muat lebih banyak', 'wide', () => loadActs(false)); m.disabled = actLoading; wrap.append(m); }
      mount(wrap);
    });
  }

  function actRow(a: Activity): HTMLElement {
    const r = h('button', `cx-act${a.task ? '' : ' flat'}`);
    r.type = 'button';
    r.disabled = !a.task;
    const who = a.actor_name ?? 'Sistem';
    r.append(avatar(who, who));
    const tx = h('div', 'cx-at');
    const line = h('div', 'cx-al');
    line.append(h('b', '', who), ` ${a.summary}`);
    tx.append(line, h('span', 'cx-time', relTime(a.created_at)));
    r.append(tx);
    if (a.task) { const id = a.task.id; r.setAttribute('aria-label', `${who} ${a.summary}. Buka detail tugas`); r.addEventListener('click', () => openDetail(id)); }
    return r;
  }


  // ------------------------------------------------------------------ Kirim ke (drop on the island)
  let send: SendS | null = null;
  const uploads: Upl[] = [];
  let uplSeq = 0;

  const fileKind = (n: string) => (n.split('.').pop() ?? '').toUpperCase();
  const uplSummary = (): UploadSummary => {
    const run = uploads.find((u) => u.state === 'running');
    const bad = uploads.find((u) => u.state === 'fail');
    return { running: !!run, label: run ? run.label : '', pct: run ? run.pct : 0, failed: !!bad && !run, failText: bad?.err ?? '' };
  };
  const pushUpl = () => { host.upload(uplSummary()); if (tab === 'tasks' && view.kind === 'send') renderSend(); };

  function startSend(files: Att[], link: string | null) {
    tab = 'tasks';
    if (!send) send = { files: [], link: '', taskId: '', tasks: null, tasksErr: null, detail: null, err: null };
    if (send.tasks?.length === 0) { send.tasks = null; send.tasksErr = null; }
    addFiles(files, send.files);
    if (link) send.link = link;
    send.err = null;
    view = { kind: 'send' };
    render();
    loadSendTasks();
  }
  function loadSendTasks() {
    const s = send; if (!s || s.tasks) return;
    api.tasks('mine', 'in_progress,revision', 50)
      .then((r) => { s.tasks = r.items; if (!s.taskId && r.items.length === 1) pickSendTask(r.items[0]!.id); })
      .catch((e) => { s.tasksErr = errMsg(e); s.tasks = []; })
      .finally(() => { if (view.kind === 'send') renderSend(); });
  }
  function pickSendTask(id: string) {
    const s = send; if (!s) return;
    s.taskId = id; s.detail = null; s.err = null;
    if (!id) { renderSend(); return; }
    api.detail(id).then((d) => { if (send === s && s.taskId === id) s.detail = d; }).catch(() => {}).finally(() => { if (view.kind === 'send') renderSend(); });
    renderSend();
  }
  function leaveSend() {
    if (send && send.files.length === 0 && !send.link && uploads.length === 0) send = null;
    view = { kind: 'list' }; render();
  }

  function fileCard(f: Att, onRemove: () => void): HTMLElement {
    const c = h('div', 'sx-file');
    const t = h('span', 'sx-ftile'); t.append(ico(ICON.file, 20));
    const i = h('div', 'cx-ai'); i.append(h('span', 'cx-an', f.name), h('span', 'cx-as', `${fmtSize(f.size)} • ${fileKind(f.name)}`));
    const x = h('button', 'xbtn'); x.type = 'button'; x.title = `Hapus ${f.name}`; x.setAttribute('aria-label', `Hapus ${f.name}`); x.append(ico(ICON.x, 14)); x.addEventListener('click', onRemove);
    c.append(t, i, x);
    return c;
  }

  function renderSend(): void {
    const s = send;
    if (!s) { view = { kind: 'list' }; return renderTasks(); }
    keepScroll(() => {
      const wrap = h('div', 'cx-pane sx');
      if (!s.files.length && !s.link && uploads.length === 0) { leaveSend(); return; }
      const bar = h('div', 'cx-bar');
      const back = btn('← Tugas', 'sm ghost', () => leaveSend());
      bar.append(back, h('span', 'cx-h', 'Kirim file dari island'));
      wrap.append(bar);
      if (s.err) wrap.append(errBox(s.err));

      const inflight = uploads.some((u) => u.state === 'running');
      if (s.files.length || s.link) {
        const box = h('div', 'sx-card');
        s.files.forEach((f) => box.append(fileCard(f, () => { s.files = s.files.filter((x) => x !== f); if (!s.files.length && !s.link) leaveSend(); else renderSend(); })));
        if (s.link) {
          const c = h('div', 'sx-file'); const t = h('span', 'sx-ftile'); t.append(ico(ICON.link, 20));
          const i = h('div', 'cx-ai'); i.append(h('span', 'cx-an', s.link), h('span', 'cx-as', 'Tautan'));
          const x = h('button', 'xbtn'); x.type = 'button'; x.setAttribute('aria-label', 'Hapus tautan'); x.append(ico(ICON.x, 14));
          x.addEventListener('click', () => { s.link = ''; if (!s.files.length) leaveSend(); else renderSend(); });
          c.append(t, i, x); box.append(c);
        }
        wrap.append(box);

        wrap.append(h('div', 'sx-lbl', 'Kirim ke tugas'));
        const sel = h('select', 'cx-in sx-sel'); sel.setAttribute('aria-label', 'Pilih tugas');
        sel.append(opt('', s.tasks === null ? 'Memuat tugas…' : (s.tasks.length ? 'Pilih tugas…' : 'Belum ada tugas yang sedang dikerjakan')));
        (s.tasks ?? []).forEach((t) => sel.append(opt(t.id, `${t.title} · ${STATUS_TEXT[t.status]}`)));
        sel.value = s.taskId; sel.disabled = s.tasks === null || s.tasks.length === 0;
        sel.addEventListener('change', () => pickSendTask(sel.value));
        wrap.append(sel);
        if (s.tasksErr) wrap.append(errBox(s.tasksErr));
        if (s.detail && !s.detail.can_submit) wrap.append(h('p', 'cx-hint', 'Anda tidak dapat mengirim hasil untuk tugas ini.'));

        const act = h('div', 'sx-actions');
        act.append(btn('Batal', '', () => { s.files = []; s.link = ''; leaveSend(); }));
        const label = 'Kirim submission';
        const go = h('button', 'cx-btn pri sx-go'); go.type = 'button'; go.append(ico(ICON.up, 16), h('span', '', label));
        const ok = !!s.taskId && (!s.detail || s.detail.can_submit) && (s.files.length > 0 || !!s.link);
        go.disabled = !ok || inflight;
        go.addEventListener('click', () => startJob(s));
        act.append(go); wrap.append(act);
      }

      // tracker
      const sec = (title: string, st: Upl['state']) => {
        const list = uploads.filter((u) => u.state === st);
        if (!list.length) return;
        wrap.append(h('div', 'sx-lbl up', title));
        list.forEach((u) => wrap.append(uplCard(u)));
      };
      sec('MENGUNGGAH', 'running'); sec('BERHASIL', 'done'); sec('GAGAL', 'fail');
      mount(wrap);
    });
  }

  function uplCard(u: Upl): HTMLElement {
    const c = h('div', `sx-up ${u.state}`);
    c.dataset.job = String(u.id);
    const ic = h('span', `sx-uic ${u.state}`);
    ic.append(ico(u.state === 'running' ? ICON.drop : u.state === 'done' ? ICON.check : '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/>', 20));
    const mid = h('div', 'cx-ai');
    if (u.state === 'running') {
      mid.append(h('span', 'cx-an', `Mengunggah ke ${u.dest}…`));
      const bar = h('div', 'sx-bar'); const i = h('i'); i.style.width = `${u.pct}%`; bar.append(i);
      const row = h('div', 'sx-barrow'); row.append(bar, h('span', 'sx-pct', `${u.pct}%`));
      mid.append(row);
    } else if (u.state === 'done') {
      mid.append(h('span', 'cx-an', u.okTitle), h('span', 'cx-as', u.okCaption));
    } else {
      mid.append(h('span', 'cx-an', 'Gagal mengunggah'), h('span', 'cx-as', u.err));
    }
    c.append(ic, mid);
    if (u.state === 'done' && u.taskId) { const b = btn('Lihat tugas', 'sm', () => openDetail(u.taskId!)); c.append(b); }
    if (u.state === 'fail') c.append(btn('Retry', 'sm danger', () => u.run()));
    const x = h('button', 'xbtn'); x.type = 'button'; x.title = u.state === 'running' ? 'Batalkan sisa file' : 'Tutup'; x.setAttribute('aria-label', x.title); x.append(ico(ICON.x, 14));
    x.addEventListener('click', () => {
      if (u.state === 'running') { u.cancelled = true; toast('Sisa file dibatalkan setelah file berjalan selesai.', 'info'); return; }
      uploads.splice(uploads.indexOf(u), 1); pushUpl();
    });
    c.append(x);
    return c;
  }

  function startJob(s: SendS) {
    const files = s.files.slice(); const link = s.link.trim();
    if (link && !isHttpUrl(link)) { s.err = 'Tautan harus berupa URL http:// atau https:// yang valid.'; renderSend(); return; }
    const t = s.tasks?.find((x) => x.id === s.taskId);
    const u: Upl = {
      id: ++uplSeq, kind: 'task', label: '', dest: '', paths: files.map((f) => f.path), sizes: Object.fromEntries(files.map((f) => [f.path, f.size])),
      pct: 0, state: 'running', err: '', cancelled: false, versions: {}, run: () => {}, okTitle: '', okCaption: '',
    };
    u.taskId = s.taskId; u.dest = t?.title ?? 'tugas'; u.label = `Mengunggah ke ${u.dest}…`;
    u.okTitle = 'Submission terkirim'; u.okCaption = `${t?.title ?? 'Tugas'} • status Direview`;
    const taskId = s.taskId;
    u.run = () => { void runJob(u, async () => {
      for (const f of files) {
        if (u.cancelled) throw new Error('Dibatalkan');
        if (u.versions[f.path]) continue;
        u.versions[f.path] = (await ipc.uploadFile(taskId, f.path)).version_id;
      }
      const r = await api.submit({ task_id: taskId, link: link || undefined, version_ids: files.map((f) => u.versions[f.path]!).filter(Boolean) });
      tasksLoadedAt = 0; tasks = null;
      host.sent({ title: 'Submission terkirim', caption: `${t?.title ?? 'Tugas'} • ${files.length ? `${files.length} file` : 'tautan'}${r.sheet_warning ? ' • Spreadsheet belum diperbarui' : ''}`, taskId });
    }); };
    uploads.push(u);
    s.files = []; s.link = ''; s.taskId = ''; s.detail = null; s.err = null;
    u.run();
  }

  async function runJob(u: Upl, fn: () => Promise<void>) {
    u.state = 'running'; u.err = ''; u.pct = 0; u.cancelled = false; pushUpl();
    try {
      await fn();
      u.state = 'done'; u.pct = 100;
      ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {});
    } catch (e) {
      u.state = 'fail'; u.err = (e as Error)?.message === 'Dibatalkan' ? 'Dibatalkan oleh pengguna' : errMsg(e);
    }
    pushUpl();
  }

  // ------------------------------------------------------------------ events from the host
  listen<{ path: string; sent: number; total: number }>('upload-progress', (e) => {
    const pct = e.payload.total ? Math.round((e.payload.sent / e.payload.total) * 100) : 0;
    progress[e.payload.path] = pct;
    uploads.forEach((u) => {
      if (u.state !== 'running' || !(e.payload.path in u.sizes)) return;
      const total = u.paths.reduce((a, p) => a + (u.sizes[p] ?? 0), 0) || 1;
      const done = u.paths.reduce((a, p) => a + (p === e.payload.path ? e.payload.sent : u.versions[p] ? u.sizes[p] ?? 0 : 0), 0);
      const np = Math.min(99, Math.round((done / total) * 100));
      if (np !== u.pct) {
        u.pct = np;
        const card = body.querySelector<HTMLElement>(`[data-job="${u.id}"]`);
        const bar = card?.querySelector<HTMLElement>('.sx-bar i'); if (bar) bar.style.width = `${np}%`;
        const pc = card?.querySelector<HTMLElement>('.sx-pct'); if (pc) pc.textContent = `${np}%`;
        host.upload(uplSummary());
      }
    });
    body.querySelectorAll<HTMLElement>('[data-prog]').forEach((el) => {
      if (el.dataset.prog === e.payload.path) { const i = el.firstElementChild as HTMLElement | null; if (i) i.style.width = `${pct}%`; }
    });
  }).catch(() => {});

  const center: Center = {
    root,
    size(maxW, maxH) {
      const w = tab === 'tasks' && view.kind === 'list' ? maxW : Math.min(maxW, 540);
      // Measure the pane at the TARGET width by pinning only the pane's own width. The host (#bubble) is never touched,
      // so a running width/height transition is not cancelled or restarted (that caused the visible jump).
      const pane = body.firstElementChild as HTMLElement | null;
      let natural = 320 + head.offsetHeight + 3;
      if (pane) {
        const chrome = body.offsetWidth > 0 ? Math.max(0, Math.min(24, body.offsetWidth - body.clientWidth + 2)) : 2;
        const prev = pane.style.width;
        pane.style.width = `${Math.max(200, w - chrome)}px`;
        natural = pane.offsetHeight + head.offsetHeight + 3;
        pane.style.width = prev;
      }
      return { w, h: Math.round(Math.min(maxH, Math.max(250, natural))) };
    },
    show() {
      if (!me) loadMe();
      refreshChrome();
      if (tab === 'tasks' && view.kind === 'list' && (tasks === null || Date.now() - tasksLoadedAt > STALE_MS) && !tasksLoading) loadTasks();
      render();
      window.setTimeout(() => tabBtns.get(tab)?.focus({ preventScroll: true }), 0);
    },
    openNew() {
      if (me && !isMgr()) { toast('Hanya Leader dan Management yang dapat membuat tugas.', 'info'); return; }
      if (tab !== 'new') setTab('new');
      window.setTimeout(() => form?.title.focus({ preventScroll: true }), 40);
    },
    hide() {
      ro.disconnect();
      window.clearTimeout(sizeTimer);
      dragging = false; root.classList.remove('dragover'); root.querySelectorAll('.ghost').forEach((g) => g.remove());
    },
    refreshChrome,
    async drop(paths) {
      const target: Att[] | null = tab === 'tasks' && view.kind === 'submit' && sub && !sub.busy ? sub.files : null;
      if (!target) {
        try {
          const r = await ipc.checkFiles(paths);
          if (r.files.length) startSend(r.files, null);
          if (r.skipped > 0) toast(`${r.skipped} file dilewati (bukan file biasa atau kosong).`, 'err');
          else if (!r.files.length) toast('Tidak ada file yang valid.', 'err');
        } catch (e) { toast(errMsg(e), 'err'); }
        return true;
      }
      try {
        const r = await ipc.checkFiles(paths);
        const n = addFiles(r.files, target);
        renderSubmit();
        if (r.skipped > 0) toast(`${r.skipped} file dilewati (bukan file biasa atau kosong).`, 'err');
        else if (n > 0) toast(`${n} file ditambahkan.`, 'ok');
      } catch (e) { toast(errMsg(e), 'err'); }
      return true;
    },
    paste(link) {
      if (tab === 'tasks' && view.kind === 'submit' && sub && !sub.busy) {
        if (!isHttpUrl(link)) { toast('Tautan tidak valid.', 'err'); return true; }
        sub.link = link.trim(); sub.err = null; renderSubmit(); toast('Tautan ditempel.', 'ok');
      } else if (isHttpUrl(link)) startSend([], link.trim());
      else toast('Tautan tidak valid.', 'err');
      return true;
    },
    setDragOver(v) { root.classList.toggle('dragover', v); },
    startSend: (files, link) => startSend(files, link),
    openTask: (id) => { openDetail(id); },
    retryFailed() { uploads.filter((u) => u.state === 'fail').forEach((u) => u.run()); },
    clearUploads() { for (let i = uploads.length - 1; i >= 0; i--) if (uploads[i]!.state !== 'running') uploads.splice(i, 1); host.upload(uplSummary()); },
    back() {
      if (view.kind === 'send' && !uploads.some((u) => u.state === 'running')) { leaveSend(); return true; }
      if (view.kind === 'submit' && sub && !sub.busy) { view = { kind: 'detail', id: sub.task.id }; render(); return true; }
      if (view.kind === 'edit' && edit && !edit.busy) { view = { kind: 'detail', id: edit.task.id }; render(); return true; }
      if (view.kind === 'detail' && tab === 'tasks') { toList(); return true; }
      return false;
    },
    // "Must stay open": a drag/upload/save/dialog is running, or the user is on a screen that waits for files
    // dragged in from another window (Kirim hasil, Tugas Baru). Blur and auto-collapse both respect this.
    busy() { return dialogOpen || dragging || saving || acting || !!sub?.busy || uploads.some((u) => u.state === 'running') || (tab === 'tasks' && (view.kind === 'submit' || view.kind === 'edit')) || (tab === 'new' && isMgr()); },
  };
  return center;
}
