// Expanded Dynamic Island = "Task Control Center" (PRD v2): tabs Tugas / Tugas Baru / Aktivitas.
// Vanilla TS on purpose (the island window is always alive; no React there). The root element is built once and
// re-attached on every expand, so drafts (new-task form, attachments) survive a collapse.
import { listen } from '@tauri-apps/api/event';
import { ipc, errMsg, toErr, type Me, type Priority, type TaskDetail, type TaskSummary } from '../lib/ipc';
import { h, ico, ICON, avatar, fmtDue, fmtSize, relTime, isHttpUrl } from './dom';
import {
  ACTIVE, ACTIVITY_FILTERS, ACTIVITY_VERB, PRIORITY_TEXT, STATUS_MARK, STATUS_TEXT, api, isStartable,
  type Activity, type DriveFolder, type Meta,
} from './model';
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
};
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
};

type Tab = 'tasks' | 'new' | 'activity';
type Filter = 'mine' | 'review' | 'proposals';
type View = { kind: 'list' } | { kind: 'detail'; id: string } | { kind: 'submit' };
type Att = { path: string; name: string; size: number; version_id?: string };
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
  let roH = 0; let lastScreen = '';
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
    body.replaceChildren(el);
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
    const [scope, status]: ['mine' | 'all', string] = filter === 'mine' ? ['mine', ACTIVE] : filter === 'review' ? ['all', 'in_review'] : ['all', 'pending_approval'];
    api.tasks(scope, status)
      .then((r) => { if (my === tasksSeq) { tasks = r.items; tasksLoadedAt = Date.now(); } })
      .catch((e) => { if (my === tasksSeq) tasksErr = errMsg(e); })
      .finally(() => { if (my === tasksSeq) { tasksLoading = false; if (tab === 'tasks' && view.kind === 'list') renderTasks(); } });
  }

  function renderTasks(): void {
    if (view.kind === 'detail') return renderDetail();
    if (view.kind === 'submit') return renderSubmit();
    keepScroll(() => {
      zoneEl = null;
      const wrap = h('div', 'cx-pane');
      const bar = h('div', 'cx-bar');
      if (isMgr()) {
        const seg = h('div', 'cx-seg');
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', 'Filter tugas');
        ([['mine', 'Tugas saya'], ['review', 'Perlu review'], ['proposals', 'Pengajuan']] as [Filter, string][]).forEach(([f, l]) => {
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
        const doing = tasks.filter((t) => t.status === 'in_progress');
        const queue = tasks.filter((t) => t.status !== 'in_progress').sort(byUrgency);
        const cols = h('div', 'cx-cols');
        const left = h('section', 'cx-col');
        left.setAttribute('aria-label', 'Daftar tugas');
        left.append(h('h3', 'cx-ch', `Daftar Tugas (${queue.length})`));
        if (queue.length === 0) left.append(h('p', 'cx-empty small', tasksLoading ? 'Memuat…' : 'Tidak ada tugas menunggu 🎉'));
        queue.forEach((t) => left.append(card(t)));
        const zone = h('section', 'cx-col cx-zone');
        zone.setAttribute('aria-label', 'Sedang Dikerjakan. Seret kartu tugas ke sini untuk memulai.');
        zone.append(h('h3', 'cx-ch', `Sedang Dikerjakan (${doing.length})`));
        if (doing.length === 0) {
          const hint = h('div', 'cx-zhint');
          hint.append(ico(ICON.drop, 22), h('span', '', 'Seret kartu tugas ke sini untuk memulai'));
          zone.append(hint);
        }
        doing.sort(byUrgency).forEach((t) => zone.append(card(t)));
        zoneEl = zone;
        cols.append(left, zone);
        wrap.append(cols);
      } else {
        const list = h('div', 'cx-list');
        if (tasks.length === 0) list.append(h('p', 'cx-empty', filter === 'review' ? 'Tidak ada hasil yang perlu direview.' : 'Tidak ada pengajuan menunggu.'));
        tasks.slice().sort(byUrgency).forEach((t) => list.append(card(t)));
        wrap.append(list);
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
    who.append(h('span', 'cx-wt', `PIC: ${names || '—'}${t.created_by ? ` · Dari: ${t.created_by.display_name}` : ''}`));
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
  let decisionNote = '';

  function openDetail(id: string) {
    tab = 'tasks';
    view = { kind: 'detail', id };
    detail = null; detailErr = null; feedback = ''; decisionNote = '';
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
    try { await fn(); toast(ok, 'ok'); tasksLoadedAt = 0; if (view.kind === 'detail') loadDetail(view.id); ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {}); }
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
      row('Pemberi tugas', t.created_by?.display_name ?? '—');
      row('PIC', t.assignees.map((a) => a.display_name).join(', ') || '—');
      row('Deadline', `${t.overdue ? 'Terlambat · ' : ''}${fmtDue(t.due_at, host.clock24())}`, t.overdue);
      row('Urgensi', PRIORITY_TEXT[t.priority]);
      if (t.project) row('Project', t.project.name);
      if (t.drive_folder) row('Folder Drive', t.drive_folder.name);
      if (t.start_at) row('Dimulai', fmtDue(t.start_at, host.clock24()));
      wrap.append(dl);
      const total = t.checklist.length; const done = t.checklist.filter((c) => c.done).length;
      if (total > 0) { wrap.append(h('div', 'cx-lbl', 'Progress')); wrap.append(progressBar(done, total)); }
      if (t.description) { const d = h('p', 'cx-desc', t.description); wrap.append(d); }

      if (t.latest_review) {
        const ok = t.latest_review.decision === 'approved';
        const bx = h('div', `cx-note ${ok ? 'ok' : 'warn'}`);
        bx.append(h('b', '', `${ok ? '✓ Disetujui' : '↻ Revisi diminta'} oleh ${t.latest_review.reviewer_name}`));
        if (t.latest_review.feedback) bx.append(h('p', '', t.latest_review.feedback));
        wrap.append(bx);
      }
      if (t.latest_submission) {
        const bx = h('div', 'cx-note');
        bx.append(h('b', '', `Pengajuan #${t.latest_submission.number} · ${t.latest_submission.submitted_by_name} · ${relTime(t.latest_submission.submitted_at)}`));
        if (t.latest_submission.message) bx.append(h('p', '', t.latest_submission.message));
        t.latest_submission.attachments.forEach((a) => bx.append(h('p', 'cx-att-line', `${a.source_type === 'external_link' ? '🔗' : '📎'} ${a.file_name ?? a.external_url ?? 'lampiran'} ${fmtSize(a.file_size)}`)));
        wrap.append(bx);
      }

      const actions = h('div', 'cx-actions');
      if (t.allowed_status.includes('in_progress') && isStartable(t.status)) actions.append(btn('▶ Mulai Tugas', 'pri', () => { void act(async () => { const r = await api.setStatus(id, 'in_progress'); if (r.status !== 'in_progress') throw { code: 'conflict', message: 'Server tidak mengubah status tugas.' }; }, 'Tugas dimulai. Waktu mulai dicatat.'); }));
      if (t.can_submit && t.status === 'in_progress') actions.append(btn('✔ Selesaikan Tugas', 'pri', () => openSubmit(t)));
      actions.append(btn('Detail di aplikasi ↗', 'ghost', () => host.openApp('task', id)));
      if (acting) actions.querySelectorAll('button').forEach((b) => { (b as HTMLButtonElement).disabled = true; });

      if (t.can_review && t.status === 'pending_approval') {
        const bx = h('div', 'cx-review');
        bx.append(h('b', '', 'Pengajuan tugas dari anggota'));
        const ta = h('textarea', 'cx-in'); ta.rows = 2; ta.placeholder = 'Catatan (opsional, wajib saat menolak)'; ta.value = decisionNote;
        ta.addEventListener('input', () => { decisionNote = ta.value; });
        const r = h('div', 'cx-row');
        const okB = btn('✓ Setujui', 'pri', () => { void act(() => api.approval(id, 'approved', decisionNote.trim()), 'Pengajuan disetujui. Tugas diberikan.'); });
        const noB = btn('✕ Tolak', '', () => { if (!decisionNote.trim()) { toast('Isi catatan untuk menolak pengajuan.', 'err'); ta.focus(); return; } void act(() => api.approval(id, 'rejected', decisionNote.trim()), 'Pengajuan ditolak.'); });
        okB.disabled = noB.disabled = acting;
        r.append(okB, noB); bx.append(ta, r); wrap.append(bx);
      }
      if (t.can_review && t.status === 'in_review' && t.latest_submission) {
        const sid = t.latest_submission.id;
        const bx = h('div', 'cx-review');
        bx.append(h('b', '', `Review pengajuan #${t.latest_submission.number}`));
        const ta = h('textarea', 'cx-in'); ta.rows = 2; ta.placeholder = 'Feedback (wajib untuk revisi)'; ta.value = feedback;
        ta.addEventListener('input', () => { feedback = ta.value; });
        const r = h('div', 'cx-row');
        const okB = btn('✓ Setujui', 'pri', () => { void act(() => api.review(id, sid, 'approved', feedback.trim()), 'Hasil disetujui. Tugas selesai.'); });
        const rvB = btn('↻ Minta revisi', '', () => { if (!feedback.trim()) { toast('Isi feedback untuk meminta revisi.', 'err'); ta.focus(); return; } void act(() => api.review(id, sid, 'revision_requested', feedback.trim()), 'Revisi diminta.'); });
        okB.disabled = rvB.disabled = acting;
        r.append(okB, rvB); bx.append(ta, r); wrap.append(bx);
      }
      wrap.append(actions);
      mount(wrap);
    });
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
      bar.append(back, h('span', 'cx-h trunc', `Selesaikan: ${s.task.title}`));
      wrap.append(bar);
      if (s.err) wrap.append(errBox(s.err));

      const dz = h('button', 'cx-dz');
      dz.type = 'button';
      dz.disabled = s.busy;
      dz.append(ico(ICON.drop, 26), h('b', '', 'Seret file ke sini atau klik untuk memilih'), h('span', 'cx-dzs', 'atau tempel link dengan Ctrl + V · maks. 10 MB · pdf, gambar, txt, md, docx, xlsx, pptx'));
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
        const go = btn('Ajukan Penyelesaian', 'pri', () => {
          if (s.link.trim() && !isHttpUrl(s.link)) { s.err = 'Tautan harus berupa URL http:// atau https:// yang valid.'; renderSubmit(); return; }
          if (s.files.length === 0 && !s.link.trim() && !s.message.trim()) { s.err = 'Tambahkan minimal satu file, tautan, atau pesan.'; renderSubmit(); return; }
          s.err = null; s.confirm = true; renderSubmit();
        });
        go.disabled = s.busy;
        actions.append(go);
      } else {
        const bx = h('div', 'cx-confirm');
        bx.setAttribute('role', 'alertdialog'); bx.setAttribute('aria-label', 'Konfirmasi pengiriman');
        bx.append(h('b', '', 'Kirim hasil untuk direview?'), h('p', '', `${s.files.length} file${s.link.trim() ? ' + 1 tautan' : ''} akan dikirim. Status tugas menjadi "Menunggu Review" setelah pengiriman berhasil.`));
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
      toast('Hasil diajukan. Menunggu review ketua.', 'ok');
      tasksLoadedAt = 0;
      ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {});
      toList(true);
    } catch (e) {
      s.busy = false; s.confirm = false;
      s.err = `${errMsg(e)} — hasil belum terkirim dan status tugas tidak berubah. Tekan "Ajukan Penyelesaian" untuk mencoba lagi.`;
      if (sub === s && view.kind === 'submit') renderSubmit();
    }
  }

  // ------------------------------------------------------------------ tab: Tugas Baru
  type Form = {
    pane: HTMLElement; title: HTMLInputElement; desc: HTMLTextAreaElement; pic: HTMLSelectElement; due: HTMLInputElement; prio: HTMLSelectElement;
    drive: HTMLSelectElement; driveNote: HTMLElement; newRow: HTMLElement; newName: HTMLInputElement; files: Att[]; fileList: HTMLElement;
    banner: HTMLElement; err: HTMLElement; submit: HTMLButtonElement; picHint: HTMLElement;
  };
  let form: Form | null = null;
  let meta: Meta | null = null;
  let metaState: 'idle' | 'loading' | 'done' = 'idle';
  let folders: DriveFolder[] = [];
  let driveState: 'idle' | 'loading' | 'ok' | 'off' = 'idle';
  let lastDrive = '';

  const NEW_FOLDER = '__new__';
  const opt = (v: string, t: string) => { const o = h('option', '', t); o.value = v; return o; };

  function buildForm(): Form {
    const pane = h('form', 'cx-pane cx-form');
    pane.noValidate = true;
    const banner = h('div', 'cx-note');
    const err = h('div', 'cx-err'); err.style.display = 'none'; err.setAttribute('role', 'alert');
    const field = (label: string, el: HTMLElement, id: string, extra?: HTMLElement) => {
      const w = h('div', 'cx-f'); const l = h('label', 'cx-lbl', label); l.htmlFor = id; el.id = id; w.append(l, el); if (extra) w.append(extra); return w;
    };
    const title = h('input', 'cx-in'); title.maxLength = 200; title.placeholder = 'Mis. Susun laporan mingguan';
    const desc = h('textarea', 'cx-in'); desc.rows = 3;
    const pic = h('select', 'cx-in');
    const picHint = h('span', 'cx-hint');
    const due = h('input', 'cx-in'); due.type = 'datetime-local';
    const prio = h('select', 'cx-in');
    PRIOS.forEach((p) => prio.append(opt(p, PRIORITY_TEXT[p])));
    prio.value = 'medium';
    const drive = h('select', 'cx-in');
    const driveNote = h('span', 'cx-hint');
    const newRow = h('div', 'cx-row'); newRow.style.display = 'none';
    const newName = h('input', 'cx-in'); newName.placeholder = 'Nama folder baru'; newName.maxLength = 120; newName.setAttribute('aria-label', 'Nama folder Drive baru');
    const mk = btn('Buat folder', 'sm pri', () => { void createFolder(); });
    const cancel = btn('Batal', 'sm ghost', () => { newRow.style.display = 'none'; drive.value = lastDrive; });
    newRow.append(newName, mk, cancel);
    drive.addEventListener('change', () => {
      if (drive.value === NEW_FOLDER) { newRow.style.display = ''; newName.focus(); } else { lastDrive = drive.value; newRow.style.display = 'none'; }
    });

    const files: Att[] = [];
    const fileList = h('div', 'cx-atts');
    const addBtn = btn('＋ Lampirkan file', 'sm', () => { void pickInto(files, paintFormFiles); });
    const filesWrap = h('div', 'cx-f');
    filesWrap.append(h('div', 'cx-lbl', 'Lampiran pendukung (seret file ke island atau pilih)'), fileList, addBtn);

    const submit = h('button', 'cx-btn pri wide');
    submit.type = 'submit';
    pane.append(banner, err,
      field('Judul tugas *', title, 'nf-title'),
      field('Deskripsi', desc, 'nf-desc'),
      field('PIC (penanggung jawab) *', pic, 'nf-pic', picHint),
      (() => { const g = h('div', 'cx-grid2'); g.append(field('Deadline', due, 'nf-due'), field('Urgensi', prio, 'nf-prio')); return g; })(),
      field('Folder Google Drive', drive, 'nf-drive', driveNote), newRow,
      filesWrap, submit);
    pane.addEventListener('submit', (e) => { e.preventDefault(); void saveTask(); });
    const f: Form = { pane, title, desc, pic, due, prio, drive, driveNote, newRow, newName, files, fileList, banner, err, submit, picHint };
    return f;
  }

  function paintFormFiles() {
    if (!form) return;
    const f = form;
    f.fileList.replaceChildren();
    if (f.files.length === 0) f.fileList.append(h('p', 'cx-empty small', 'Belum ada lampiran.'));
    f.files.forEach((x) => f.fileList.append(attRow(x, () => { f.files.splice(f.files.indexOf(x), 1); paintFormFiles(); })));
  }

  function formError(msg: string | null) {
    if (!form) return;
    form.err.style.display = msg ? '' : 'none';
    form.err.textContent = msg ? `⚠ ${msg}` : '';
  }

  function fillPic() {
    if (!form || !me) return;
    const f = form; const prev = f.pic.value;
    f.pic.replaceChildren();
    const mgr = isMgr();
    if (mgr) f.pic.append(opt('', '— Pilih PIC —'));
    f.pic.append(opt(me.user.id, `Saya (${me.user.display_name})`));
    (meta?.members ?? []).filter((m) => m.user_id !== me!.user.id).forEach((m) => f.pic.append(opt(m.user_id, m.display_name)));
    f.pic.value = [...f.pic.options].some((o) => o.value === prev) && prev ? prev : mgr ? '' : me.user.id;
    f.picHint.textContent = !mgr && !(meta?.members.length) ? 'Anggota mengajukan tugas untuk dirinya sendiri.' : '';
    f.banner.className = `cx-note ${mgr ? 'ok' : 'warn'}`;
    f.banner.textContent = mgr ? 'Tugas langsung diberikan ke PIC dengan status "Ditugaskan".' : 'Pengajuan dikirim ke ketua dan menunggu persetujuan (status "Menunggu Persetujuan").';
    f.submit.textContent = mgr ? 'Simpan & Berikan Tugas' : 'Ajukan untuk Persetujuan';
  }

  function fillDrive() {
    if (!form) return;
    const f = form; const prev = f.drive.value;
    f.drive.replaceChildren(opt('', driveState === 'loading' ? 'Memuat folder…' : 'Tanpa folder Drive'));
    folders.forEach((d) => f.drive.append(opt(d.id, d.name)));
    if (driveState === 'ok') f.drive.append(opt(NEW_FOLDER, '＋ Buat folder baru…'));
    f.drive.value = [...f.drive.options].some((o) => o.value === prev) ? prev : '';
    lastDrive = f.drive.value === NEW_FOLDER ? '' : f.drive.value;
    f.drive.disabled = driveState !== 'ok' && driveState !== 'idle';
    f.driveNote.textContent = driveState === 'off' ? 'Google Drive belum tersambung di workspace ini. Pengisian folder bersifat opsional.' : '';
  }

  function loadFormData() {
    if (metaState === 'idle') {
      metaState = 'loading';
      api.meta().then((m) => { meta = m; }).catch(() => { meta = null; /* members cannot read /meta: PIC = self */ })
        .finally(() => { metaState = 'done'; fillPic(); });
    }
    if (driveState === 'idle') {
      driveState = 'loading'; fillDrive();
      api.driveFolders().then((r) => { folders = r.items; driveState = 'ok'; }).catch(() => { driveState = 'off'; })
        .finally(fillDrive);
    }
  }

  async function createFolder() {
    if (!form) return;
    const name = form.newName.value.trim();
    if (!name) { toast('Isi nama folder terlebih dahulu.', 'err'); form.newName.focus(); return; }
    if (saving) return;
    saving = true;
    try {
      const d = await api.createDriveFolder(name);
      folders = [...folders, d];
      form.newName.value = ''; form.newRow.style.display = 'none';
      fillDrive(); form.drive.value = d.id; lastDrive = d.id;
      toast(`Folder "${d.name}" dibuat di Drive.`, 'ok');
    } catch (e) { toast(errMsg(e), 'err'); }
    finally { saving = false; }
  }

  async function saveTask() {
    if (!form || !me || saving) return;
    const f = form;
    formError(null);
    const title = f.title.value.trim();
    if (!title) { formError('Judul tugas wajib diisi.'); f.title.focus(); return; }
    if (!f.pic.value) { formError('Pilih PIC terlebih dahulu.'); f.pic.focus(); return; }
    let dueIso: string | undefined;
    if (f.due.value) {
      const d = new Date(f.due.value);
      if (Number.isNaN(d.getTime())) { formError('Deadline tidak valid.'); f.due.focus(); return; }
      if (d.getTime() < Date.now() - 60_000) { formError('Deadline sudah lewat. Pilih waktu yang akan datang.'); f.due.focus(); return; }
      dueIso = d.toISOString();
    }
    const driveId = f.drive.value && f.drive.value !== NEW_FOLDER ? f.drive.value : undefined;
    saving = true; f.submit.disabled = true; const label = f.submit.textContent; f.submit.textContent = 'Menyimpan…';
    try {
      const r = await api.createTask({
        title, description: f.desc.value.trim() || undefined, priority: f.prio.value, due_at: dueIso,
        assignee_ids: [f.pic.value], drive_folder_id: driveId, checklist: [],
      });
      let failed = 0;
      if (f.files.length) {
        const ids: string[] = [];
        for (const a of f.files) {
          try { const u = await ipc.uploadFile(r.id, a.path); ids.push(u.version_id); a.version_id = u.version_id; } catch { failed++; }
        }
        if (ids.length) { try { await api.addReferences(r.id, ids); } catch { failed += ids.length; } }
      }
      const proposed = r.status === 'pending_approval' || !isMgr();
      toast(failed ? `${proposed ? 'Pengajuan terkirim' : 'Tugas dibuat'}, tetapi ${failed} lampiran gagal diunggah.` : proposed ? 'Pengajuan terkirim. Menunggu persetujuan ketua.' : 'Tugas dibuat dan diberikan.', failed ? 'err' : 'ok');
      f.title.value = ''; f.desc.value = ''; f.due.value = ''; f.prio.value = 'medium'; f.files.length = 0; paintFormFiles();
      if (isMgr()) f.pic.value = '';
      tasksLoadedAt = 0; tasks = null;
      ipc.refreshMe().then((m) => { me = m; refreshChrome(); }).catch(() => {});
    } catch (e) {
      formError(`${errMsg(e)} — tugas belum tersimpan.`);
    } finally {
      saving = false; f.submit.disabled = false; f.submit.textContent = label;
    }
  }

  function renderNew() {
    if (!form) { form = buildForm(); paintFormFiles(); fillPic(); fillDrive(); }
    mount(form.pane);
    loadFormData();
    if (!me) loadMe();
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
      .catch((e) => { if (my === actSeq) actErr = toErr(e).code === 'not_found' ? 'Fitur aktivitas belum tersedia di server workspace ini.' : errMsg(e); })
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
    const who = a.actor?.display_name ?? 'Seseorang';
    r.append(avatar(who, a.actor?.user_id ?? who));
    const tx = h('div', 'cx-at');
    const line = h('div', 'cx-al');
    line.append(h('b', '', who), ` ${ACTIVITY_VERB[a.activity_type] ?? a.activity_type.replace(/_/g, ' ')} `);
    if (a.task) line.append(h('em', '', a.task.title));
    tx.append(line, h('span', 'cx-time', relTime(a.created_at)));
    r.append(tx);
    if (a.task) { const id = a.task.id; r.setAttribute('aria-label', `${who} ${ACTIVITY_VERB[a.activity_type] ?? ''} ${a.task.title}. Buka detail tugas`); r.addEventListener('click', () => openDetail(id)); }
    return r;
  }

  // ------------------------------------------------------------------ events from the host
  listen<{ path: string; sent: number; total: number }>('upload-progress', (e) => {
    const pct = e.payload.total ? Math.round((e.payload.sent / e.payload.total) * 100) : 0;
    progress[e.payload.path] = pct;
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
        const chrome = Math.max(0, (root.parentElement?.offsetWidth ?? w) - body.clientWidth); // borders / scrollbar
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
      const target: Att[] | null = tab === 'tasks' && view.kind === 'submit' && sub && !sub.busy ? sub.files : tab === 'new' && form ? form.files : null;
      if (!target) { toast('Buka tugas yang sedang dikerjakan lalu pilih "Selesaikan Tugas", atau tab "Tugas Baru", untuk melampirkan file.', 'info'); return true; }
      try {
        const r = await ipc.checkFiles(paths);
        const n = addFiles(r.files, target);
        if (tab === 'new') paintFormFiles(); else renderSubmit();
        if (r.skipped > 0) toast(`${r.skipped} file dilewati (tipe tidak didukung atau lebih dari 10 MB).`, 'err');
        else if (n > 0) toast(`${n} file ditambahkan.`, 'ok');
      } catch (e) { toast(errMsg(e), 'err'); }
      return true;
    },
    paste(link) {
      if (tab === 'tasks' && view.kind === 'submit' && sub && !sub.busy) {
        if (!isHttpUrl(link)) { toast('Tautan tidak valid.', 'err'); return true; }
        sub.link = link.trim(); sub.err = null; renderSubmit(); toast('Tautan ditempel.', 'ok');
      } else toast('Tempel tautan di layar "Selesaikan Tugas".', 'info');
      return true;
    },
    setDragOver(v) { root.classList.toggle('dragover', v); },
    back() {
      if (view.kind === 'submit' && sub && !sub.busy) { view = { kind: 'detail', id: sub.task.id }; render(); return true; }
      if (view.kind === 'detail' && tab === 'tasks') { toList(); return true; }
      return false;
    },
    // "Must stay open": a drag/upload/save/dialog is running, or the user is on a screen that waits for files
    // dragged in from another window (Selesaikan Tugas, Tugas Baru). Blur and auto-collapse both respect this.
    busy() { return dialogOpen || dragging || saving || acting || !!sub?.busy || (tab === 'tasks' && view.kind === 'submit') || tab === 'new'; },
  };
  return center;
}
