import { useCallback, useEffect, useRef, useState } from 'react';
import { ipc, on, type Me, type NavTarget, type PendingDrop, type Phase, type Profile, type Settings, type View, type WorkspaceList } from './lib/ipc';
import { Setup, Lock, WorkspaceLogin, WorkspacePicker } from './screens/auth';
import FocusWorkspace from './screens/focus';
import { OverviewScreen } from './screens/overview';
import { WorkHistory } from './screens/history';
import { TimeSpreadsheet } from './screens/spreadsheet';
import { InsightsScreen } from './screens/insights';
import { Home, TaskList, TaskDetailView, CreateTask, clearListCache } from './screens/tasks';
import { Notifications, SettingsScreen } from './screens/misc';
import { ActivityScreen } from './screens/activity';
import { CalendarScreen } from './screens/calendar';
import { WorkspaceSwitcher } from './components/WorkspaceSwitcher';
import { Empty, Header, Spinner, clearAsyncCache } from './ui';
import { SnapIndicator } from './components/SnapIndicator';
import Icon from './components/Icon';
import { initials as ini } from './lib/format';

// Nav vocabulary follows the Calm design sheets: "Workspace" group (Beranda / Tugas / Notifikasi) and "Focus & Productivity".
type NavItem = { view: View; label: string; icon: string };
const MAIN: NavItem[] = [{ view: 'home', label: 'Beranda', icon: 'home' }, { view: 'tasks', label: 'Tugas', icon: 'tasks' }, { view: 'calendar', label: 'Kalender', icon: 'calendar' }, { view: 'activity', label: 'Aktivitas', icon: 'activity' }, { view: 'notifications', label: 'Notifikasi', icon: 'bell' }];
const FOCUS: NavItem[] = [
  { view: 'overview', label: 'Overview', icon: 'dashboard' }, { view: 'focus', label: 'Focus Workspace', icon: 'clock' }, { view: 'history', label: 'Work History', icon: 'history' },
  { view: 'spreadsheet', label: 'Time Spreadsheet', icon: 'table' }, { view: 'insights', label: 'Insights', icon: 'chart' }, { view: 'prefs', label: 'Preferences', icon: 'sliders' },
];
/** Designed, not built yet (stage 3+): the nav entry exists, the screen says so. */
const SOON = new Set<View>(['prefs']);
function ComingSoon({ title }: { title: string }) {
  return <div className="flex h-full min-h-0 flex-col"><Header title={title} sub="Layar ini menyusul di tahap berikutnya." /><Empty>Belum tersedia di aplikasi desktop.</Empty></div>;
}
const ROLE_LABEL: Record<string, string> = { leader: 'Leader', management: 'Management', member: 'Member' };

function applyTheme(t: Settings['theme']) {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export default function App() {
  const [phase, setPhase] = useState<Phase | null>(null);
  const [wizard, setWizard] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [lockout, setLockout] = useState(0);
  const [profile, setProfile] = useState<Profile | null>(null);
  // Right after a workspace login with > 1 workspace: hold the auth layout until one is chosen (once per login).
  const [picker, setPicker] = useState<WorkspaceList | null>(null);
  const phaseRef = useRef<Phase | null>(null);
  const [nav, setNav] = useState<NavTarget>(() => {
    // Rust opens the panel as index.html?view=..&id=.. (tray, shortcut, notification click).
    const q = new URLSearchParams(window.location.search); const v = q.get('view') as View | null;
    return v ? { view: v, id: q.get('id') ?? undefined } : { view: 'home' };
  });
  const [, setStack] = useState<NavTarget[]>([]);
  const [expired, setExpired] = useState(false);
  const [offline, setOffline] = useState(false);
  const [pending, setPending] = useState<PendingDrop>(null);
  const wizardInit = useRef(false);

  const commitPhase = useCallback((p: Phase) => { phaseRef.current = p; setPhase(p); }, []);
  const picking = useRef(false);
  // Right after a workspace login: GET /api/desktop/workspaces. Missing endpoint, an error or <= 1 item => straight to the app.
  // The phase stays 'login' while we ask, so the dock layout never flashes before the picker.
  const enterReady = useCallback(async (m: Me) => {
    if (picking.current) return;
    picking.current = true;
    let list: WorkspaceList | null = null;
    try { const w = await ipc.workspaces(); if (Array.isArray(w?.items) && w.items.length > 1) list = w; } catch { /* no picker */ }
    picking.current = false;
    setMe(m); setExpired(false);
    if (list) setPicker(list);
    commitPhase('ready');
  }, [commitPhase]);

  const load = useCallback(async () => {
    const r = await ipc.getPhase();
    setSettings(r.settings); setMe(r.me); setLockout(r.lockout_seconds); setProfile(r.profile);
    if (r.phase === 'setup' && !wizardInit.current) { wizardInit.current = true; setWizard(true); }
    if (r.phase === 'ready' && phaseRef.current === 'login' && r.me) { void enterReady(r.me); return; }
    if (picking.current) return;
    commitPhase(r.phase);
  }, [commitPhase, enterReady]);

  useEffect(() => { load().catch(() => commitPhase('locked')); }, [load]);
  useEffect(() => { if (settings) applyTheme(settings.theme); }, [settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!phase) return;
    ipc.panelMode(phase === 'ready' && !wizard && !picker ? 'dock' : 'auth').catch(() => {});
  }, [phase, wizard, picker]);

  // Cached screen data belongs to one signed-in session: drop it on lock/login/picker so nothing leaks between accounts or workspaces.
  useEffect(() => { if (phase !== 'ready' || picker) { clearAsyncCache(); clearListCache(); } }, [phase, picker]);

  const go = useCallback((view: View, id?: string) => {
    setNav((cur) => { setStack((s) => [...s.slice(-8), cur]); return { view, id }; });
  }, []);
  const back = useCallback(() => {
    setStack((s) => { const p = s[s.length - 1]; setNav(p ?? { view: 'home' }); return s.slice(0, -1); });
  }, []);
  const tab = useCallback((view: View) => { setStack([]); setNav({ view }); }, []);

  useEffect(() => {
    const un: Promise<() => void>[] = [
      on<{ phase: Phase }>('phase-changed', () => { load().catch(() => {}); }),
      on('session-expired', () => { setExpired(true); load().catch(() => {}); }),
      on<NavTarget>('navigate', (t) => { setStack([]); setNav(t); }),
      on<Settings>('settings-changed', (s) => setSettings(s)),
      on<{ offline: boolean }>('bubble-state', (s) => setOffline(!!s.offline)),
      on('drop-pending', () => { ipc.pendingDrop().then(setPending).catch(() => {}); }),
    ];
    ipc.pendingDrop().then(setPending).catch(() => {}); // a drop on the island may have created this window
    // Esc closes the dock panel only; auth screens (PIN typing, picker) must never vanish on Esc.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && phaseRef.current === 'ready') ipc.panelClose().catch(() => {}); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); un.forEach((p) => p.then((f) => f()).catch(() => {})); };
  }, [load]);

  if (!phase || !settings) return <Spinner />;
  if (picker && me) return (
    <WorkspacePicker me={me} list={picker}
      onDone={(m) => { setMe(m); setPicker(null); commitPhase('ready'); }}
      onSwitchAccount={() => { ipc.wsLogout().catch(() => {}).finally(() => { setPicker(null); setMe(null); load().catch(() => {}); }); }} />
  );
  if (wizard) return <Setup settings={settings} onDone={() => { setWizard(false); load().catch(() => {}); }} />;
  if (phase === 'setup') return <Setup settings={settings} onDone={() => load().catch(() => {})} />;
  if (phase === 'locked') return <Lock lockoutSeconds={lockout} profile={profile} onUnlocked={() => load().catch(() => {})} />;
  if (phase === 'login') return <WorkspaceLogin notice={expired ? 'Sesi berakhir. Silakan masuk kembali.' : null} onLoggedIn={(m) => { void enterReady(m); }} />;
  if (!me) return <Spinner />;

  const quickCreate = me.role !== 'member';
  const activeView = nav.view === 'task' || nav.view === 'create' ? 'tasks' : nav.view;
  const roleLabel = ROLE_LABEL[me.role] ?? 'Member';
  const label = (v: View) => [...MAIN, ...FOCUS].find((t) => t.view === v)?.label ?? 'Segera hadir';
  const link = (t: NavItem) => (
    <button key={t.view} onClick={() => tab(t.view)} aria-current={activeView === t.view ? 'page' : undefined} title={t.label} className="nav-link">
      <Icon name={t.icon} className="h-[18px] w-[18px] shrink-0" /><span data-rail="hide">{t.label}</span>
      {t.view === 'notifications' && me.stats.unread > 0 && <span data-rail="hide" className="nav-badge" aria-label={`${me.stats.unread} belum dibaca`}>{me.stats.unread > 99 ? '99+' : me.stats.unread}</span>}
    </button>
  );
  return (
    <div className="app-shell">
      <SnapIndicator />
      <header className="titlebar" data-tauri-drag-region>
        <span aria-hidden className="logo" data-tauri-drag-region>W</span>
        <span className="name" data-tauri-drag-region>Workspace</span>
        <span className={`conn ${offline ? '!text-warn' : ''}`} data-narrow="hide" data-tauri-drag-region title={offline ? 'Offline' : 'Terhubung'}><i aria-hidden className={`h-1.5 w-1.5 rounded-full ${offline ? 'bg-warn' : 'bg-primary'}`} />{offline ? 'Offline' : 'Terhubung'}</span>
        <div className="flex items-center gap-0.5">
          <button className="win-btn" aria-label="Minimize" title="Minimize" onClick={() => ipc.panelMinimize().catch(() => {})}><Icon name="minus" className="h-4 w-4" /></button>
          <button className="win-btn close" aria-label="Tutup panel" title="Tutup panel" onClick={() => ipc.panelClose().catch(() => {})}><Icon name="close" className="h-4 w-4" /></button>
        </div>
      </header>
      <div className="app-body">
        <aside className="app-sidebar">
          <div data-rail="hide" className="mb-3">
            <WorkspaceSwitcher me={me} onSwitched={(m) => { clearAsyncCache(); clearListCache(); setStack([]); setNav({ view: 'home' }); setMe(m); }}>
              <span className="ws-card !mb-0">
                <span aria-hidden className="avatar-sage h-9 w-9 !rounded-lg text-xs">{ini(me.workspace.name)}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold leading-tight text-ink">{me.workspace.name}</span><span className="block truncate text-[11px] leading-tight text-muted">{roleLabel}</span></span>
                <Icon name="chevron" className="h-4 w-4 shrink-0 text-muted" />
              </span>
            </WorkspaceSwitcher>
          </div>
          <p data-rail="hide" className="section-head mb-2 px-3">Workspace</p>
          <nav aria-label="Workspace" className="flex flex-col gap-0.5">{MAIN.map(link)}</nav>
          <p data-rail="hide" className="section-head mb-2 mt-5 px-3">Focus &amp; Productivity</p>
          <nav aria-label="Focus dan produktivitas" className="flex flex-col gap-0.5">{FOCUS.map(link)}</nav>
          <button className="user-chip" onClick={() => tab('settings')} aria-current={activeView === 'settings' ? 'page' : undefined} aria-label="Pengaturan" title="Pengaturan">
            <span aria-hidden className="avatar-sage h-8 w-8 text-xs">{ini(me.user.display_name)}</span>
            <span data-rail="hide" className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{me.user.display_name}</span>
            <Icon name="more" className="h-5 w-5 shrink-0 text-muted" />
          </button>
        </aside>
        <main className="app-main">
          {pending && ((pending.files?.length ?? 0) > 0 || pending.link) && (
            <div className="mx-7 mt-4 flex flex-none items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary-soft px-4 py-3 text-sm text-primary-dark" role="status">
              <span>Dari island: {[pending.files?.length ? `${pending.files.length} file` : '', pending.link ? 'tautan' : ''].filter(Boolean).join(' + ')} siap dilampirkan. Buka tugas, lalu tekan <b>Kirim hasil</b>.</span>
              <button className="btn btn-sm shrink-0" onClick={() => ipc.clearPendingDrop().catch(() => {})}>Batal</button>
            </div>
          )}
          <div className="main-content">
            {nav.view === 'home' && <Home me={me} go={go} onMe={setMe} />}
            {nav.view === 'tasks' && <TaskList me={me} go={go} />}
            {nav.view === 'calendar' && <CalendarScreen me={me} go={go} />}
            {nav.view === 'activity' && <ActivityScreen go={go} />}
            {nav.view === 'overview' && <OverviewScreen go={go} />}
            {nav.view === 'focus' && <FocusWorkspace />}
            {nav.view === 'history' && <WorkHistory go={go} />}
            {nav.view === 'spreadsheet' && <TimeSpreadsheet />}
            {nav.view === 'insights' && <InsightsScreen />}
            {SOON.has(nav.view) && <ComingSoon title={label(nav.view)} />}
            {nav.view === 'task' && nav.id && <TaskDetailView key={nav.id} id={nav.id} me={me} go={go} onBack={back} />}
            {nav.view === 'create' && (quickCreate ? <CreateTask onBack={back} onCreated={(id) => { setStack([]); setNav({ view: 'task', id }); }} /> : <TaskList me={me} go={go} />)}
            {nav.view === 'notifications' && <Notifications go={go} onMe={setMe} />}
            {nav.view === 'settings' && <SettingsScreen settings={settings} onSettings={setSettings} me={me} offline={offline} />}
          </div>
        </main>
      </div>
    </div>
  );
}
