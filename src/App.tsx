import { useCallback, useEffect, useRef, useState } from 'react';
import { ipc, on, type Me, type NavTarget, type PendingDrop, type Phase, type Profile, type Settings, type View, type WorkspaceList } from './lib/ipc';
import { Setup, Lock, WorkspaceLogin, WorkspacePicker } from './screens/auth';
import { Home, TaskList, TaskDetailView, CreateTask } from './screens/tasks';
import { Notifications, SettingsScreen } from './screens/misc';
import { Spinner } from './ui';
import { SnapIndicator } from './components/SnapIndicator';

const TABS: { view: View; label: string; icon: string }[] = [
  { view: 'home', label: 'Beranda', icon: '⌂' }, { view: 'tasks', label: 'Task', icon: '☑' },
  { view: 'notifications', label: 'Notifikasi', icon: '🔔' }, { view: 'settings', label: 'Pengaturan', icon: '⚙' },
];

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
  const initials = me.user.display_name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase();
  return (
    <div className="app-shell">
      <SnapIndicator />
      <aside className="app-sidebar">
        <div className="brand-lockup">
          <div className="brand-mark">W</div>
          <div className="brand-copy"><strong>workspace</strong><span>DESKTOP</span></div>
        </div>
        <div className="workspace-switcher">
          <div className="workspace-avatar">{me.workspace.name.slice(0, 1).toUpperCase()}</div>
          <div className="workspace-meta"><strong>{me.workspace.name}</strong><span>{me.role === 'member' ? 'Member workspace' : 'Workspace manager'}</span></div>
          <span className="switcher-chevron">⌄</span>
        </div>
        <div className="sidebar-label">MENU UTAMA</div>
        <nav className="sidebar-nav" aria-label="Navigasi utama">
          {TABS.map((t) => {
            const active = activeView === t.view;
            return (
              <button key={t.view} onClick={() => tab(t.view)} aria-current={active ? 'page' : undefined}
                className={`sidebar-link ${active ? 'active' : ''}`}>
                <span className="sidebar-icon" aria-hidden>{t.icon}</span>
                <span>{t.label}</span>
                {t.view === 'notifications' && me.stats.unread > 0 && <span className="sidebar-count">{me.stats.unread > 99 ? '99+' : me.stats.unread}</span>}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-help"><span className="help-icon">?</span><div><strong>Butuh bantuan?</strong><span>Buka workspace web untuk panduan.</span><button onClick={() => ipc.openWeb().catch(() => {})}>Pusat bantuan ↗</button></div></div>
        <div className="sidebar-profile">
          <div className="profile-avatar">{initials || 'U'}</div>
          <div className="profile-meta"><strong>{me.user.display_name}</strong><span>{me.user.email}</span></div>
          <button className="profile-more" title="Pengaturan" onClick={() => tab('settings')}>···</button>
        </div>
      </aside>
      <main className="app-main">
        <div className="window-chrome" data-tauri-drag-region>
          <div className="chrome-context" data-tauri-drag-region><span className="chrome-dot" /><span data-tauri-drag-region>Workspace Desktop</span><span className="chrome-separator">/</span><span className="chrome-current" data-tauri-drag-region>{TABS.find((t) => t.view === activeView)?.label ?? 'Detail task'}</span></div>
          <div className="chrome-actions">
            <span className={`connection-state ${offline ? 'is-offline' : ''}`}><i /> {offline ? 'Offline' : 'Terhubung'}</span>
            <button className="window-control" aria-label="Minimize" title="Minimize" onClick={() => ipc.panelMinimize().catch(() => {})}>−</button>
            <button className="window-control window-control-close" aria-label="Tutup panel" title="Tutup panel" onClick={() => ipc.panelClose().catch(() => {})}>×</button>
          </div>
        </div>
        {pending && ((pending.files?.length ?? 0) > 0 || pending.link) && (
          <div className="drop-banner" role="status">
            <span>📎 Dari island: {[pending.files?.length ? `${pending.files.length} file` : '', pending.link ? 'tautan' : ''].filter(Boolean).join(' + ')} siap dilampirkan. Buka task, lalu tekan <b>Submit Work</b>.</span>
            <button className="btn btn-sm" onClick={() => ipc.clearPendingDrop().catch(() => {})}>Batal</button>
          </div>
        )}
        <div className="main-content">
          {nav.view === 'home' && <Home me={me} go={go} quickCreate={quickCreate} onMe={setMe} />}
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
