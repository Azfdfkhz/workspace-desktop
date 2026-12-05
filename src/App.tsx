import { useCallback, useEffect, useRef, useState } from 'react';
import { ipc, on, type Me, type NavTarget, type PendingDrop, type Phase, type Profile, type Settings, type View, type WorkspaceList } from './lib/ipc';
import { Setup, Lock, WorkspaceLogin, WorkspacePicker } from './screens/auth';
import { Home, TaskList, TaskDetailView, CreateTask } from './screens/tasks';
import { Notifications, SettingsScreen } from './screens/misc';
import { Spinner } from './ui';
import { SnapIndicator } from './components/SnapIndicator';
import Icon from './components/Icon';
import Avatar from './components/Avatar';
import { initials as ini } from './lib/format';

// Nav vocabulary follows the website (Dashboard / Tugas / Pengaturan). Notifications live in the top bar bell, as on the website.
const TABS: { view: View; label: string; icon: string }[] = [
  { view: 'home', label: 'Dashboard', icon: 'dashboard' }, { view: 'tasks', label: 'Tugas', icon: 'tasks' },
  { view: 'notifications', label: 'Notifikasi', icon: 'bell' }, { view: 'settings', label: 'Pengaturan', icon: 'settings' },
];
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
  const current = TABS.find((t) => t.view === activeView)?.label ?? 'Detail tugas';
  const side = TABS.filter((t) => t.view !== 'notifications');
  const link = (t: (typeof TABS)[number]) => (
    <button key={t.view} onClick={() => tab(t.view)} aria-current={activeView === t.view ? 'page' : undefined} title={t.label} className="nav-link">
      <Icon name={t.icon} className="h-5 w-5 shrink-0" /><span data-rail="hide">{t.label}</span>
    </button>
  );
  return (
    <div className="app-shell">
      <SnapIndicator />
      <aside className="app-sidebar">
        <div className="mb-5 flex items-center gap-3">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-xl font-bold text-on-primary">T</span>
          <span data-rail="hide" className="text-xl font-bold tracking-tight text-ink">Teamspace</span>
        </div>
        <div data-rail="hide" className="mb-[26px] flex h-[52px] items-center gap-3 rounded-2xl bg-sunken px-3">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-xs font-bold text-primary-dark">{ini(me.workspace.name)}</span>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold leading-tight text-ink">{me.workspace.name}</p><p className="truncate text-xs leading-tight text-muted">{roleLabel}</p></div>
        </div>
        <p data-rail="hide" className="section-head mb-2.5 px-3.5">Utama</p>
        <nav aria-label="Navigasi utama" className="flex flex-col gap-1">{side.filter((t) => t.view !== 'settings').map(link)}</nav>
        <p data-rail="hide" className="section-head mb-2.5 mt-5 px-3.5">Workspace</p>
        <nav aria-label="Workspace" className="flex flex-col gap-1">{side.filter((t) => t.view === 'settings').map(link)}</nav>
        <div className="mt-auto flex items-center gap-3 pt-6">
          <Avatar name={me.user.display_name} size="lg" />
          <div data-rail="hide" className="min-w-0 flex-1"><p className="truncate text-sm font-semibold leading-tight text-ink">{me.user.display_name}</p><p className="truncate text-xs leading-tight text-muted">{roleLabel}</p></div>
          <button data-rail="hide" className="flex h-9 w-9 items-center justify-center rounded-xl text-muted hover:bg-sunken hover:text-ink" aria-label="Buka di web" title="Buka Workspace di web" onClick={() => ipc.openWeb().catch(() => {})}><Icon name="external" className="h-5 w-5" /></button>
        </div>
      </aside>
      <main className="app-main">
        <header className="topbar">
          <div className="topbar-bar" data-tauri-drag-region>
                        <span data-tauri-drag-region className="truncate text-sm font-semibold text-ink">{current}</span>
            <span className={`ml-auto flex shrink-0 items-center gap-2 text-xs ${offline ? 'text-warn' : 'text-muted'}`} data-narrow="hide" title={offline ? 'Offline' : 'Terhubung'}><i aria-hidden className={`h-2 w-2 rounded-full ${offline ? 'bg-warn' : 'bg-primary'}`} />{offline ? 'Offline' : 'Terhubung'}</span>
          </div>
          {quickCreate && <button onClick={() => go('create')} aria-label="Buat tugas" title="Buat tugas" className="flex h-11 shrink-0 items-center whitespace-nowrap rounded-xl bg-primary-deep px-4 text-sm font-semibold text-on-primary shadow-card transition-colors hover:bg-forest max-[640px]:w-11 max-[640px]:justify-center max-[640px]:px-0">+<span className="ml-1 max-[640px]:hidden">Buat tugas</span></button>}
          <button onClick={() => tab('notifications')} aria-label={me.stats.unread ? `Notifikasi, ${me.stats.unread} belum dibaca` : 'Notifikasi'} aria-current={activeView === 'notifications' ? 'page' : undefined} className={`topbar-tile ${activeView === 'notifications' ? 'on' : ''}`}>
            <Icon name="bell" className="h-5 w-5" />
            {me.stats.unread > 0 && <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-bad px-1 text-[10px] font-bold text-white ring-2 ring-canvas">{me.stats.unread > 99 ? '99+' : me.stats.unread}</span>}
          </button>
          <button onClick={() => tab('settings')} aria-label="Pengaturan akun" title="Pengaturan" className="topbar-tile optional !bg-peach text-sm font-bold !text-peach-ink">{ini(me.user.display_name)}</button>
          <div className="topbar-win">
            <button className="win-btn" aria-label="Minimize" title="Minimize" onClick={() => ipc.panelMinimize().catch(() => {})}><Icon name="minus" className="h-4 w-4" /></button>
            <button className="win-btn close" aria-label="Tutup panel" title="Tutup panel" onClick={() => ipc.panelClose().catch(() => {})}><Icon name="close" className="h-4 w-4" /></button>
          </div>
        </header>
        {pending && ((pending.files?.length ?? 0) > 0 || pending.link) && (
          <div className="mb-4 flex flex-none items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary-soft px-4 py-3 text-sm text-primary-dark" role="status">
            <span>Dari island: {[pending.files?.length ? `${pending.files.length} file` : '', pending.link ? 'tautan' : ''].filter(Boolean).join(' + ')} siap dilampirkan. Buka tugas, lalu tekan <b>Kirim hasil</b>.</span>
            <button className="btn btn-sm shrink-0" onClick={() => ipc.clearPendingDrop().catch(() => {})}>Batal</button>
          </div>
        )}
        <div className="main-content">
          {nav.view === 'home' && <Home me={me} go={go} onMe={setMe} />}
          {nav.view === 'tasks' && <TaskList me={me} go={go} />}
          {nav.view === 'task' && nav.id && <TaskDetailView key={nav.id} id={nav.id} me={me} onBack={back} />}
          {nav.view === 'create' && (quickCreate ? <CreateTask onBack={back} onCreated={(id) => { setStack([]); setNav({ view: 'task', id }); }} /> : <TaskList me={me} go={go} />)}
          {nav.view === 'notifications' && <Notifications go={go} onMe={setMe} />}
          {nav.view === 'settings' && <SettingsScreen settings={settings} onSettings={setSettings} />}
        </div>
      </main>
    </div>
  );
}
