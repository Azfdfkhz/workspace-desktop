import { useCallback, useEffect, useRef, useState } from 'react';
import { ipc, on, type Me, type NavTarget, type Phase, type Settings, type View } from './lib/ipc';
import { Setup, Lock, WorkspaceLogin } from './screens/auth';
import { Home, TaskList, TaskDetailView, CreateTask } from './screens/tasks';
import { Notifications, SettingsScreen } from './screens/misc';
import { Spinner } from './ui';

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
  const [nav, setNav] = useState<NavTarget>(() => {
    // Rust opens the panel as index.html?view=..&id=.. (tray, shortcut, notification click).
    const q = new URLSearchParams(window.location.search); const v = q.get('view') as View | null;
    return v ? { view: v, id: q.get('id') ?? undefined } : { view: 'home' };
  });
  const [, setStack] = useState<NavTarget[]>([]);
  const [expired, setExpired] = useState(false);
  const wizardInit = useRef(false);

  const load = useCallback(async () => {
    const r = await ipc.getPhase();
    setSettings(r.settings); setMe(r.me); setLockout(r.lockout_seconds);
    if (r.phase === 'setup' && !wizardInit.current) { wizardInit.current = true; setWizard(true); }
    setPhase(r.phase);
  }, []);

  useEffect(() => { load().catch(() => setPhase('locked')); }, [load]);
  useEffect(() => { if (settings) applyTheme(settings.theme); }, [settings?.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!phase) return;
    ipc.panelMode(phase === 'ready' && !wizard ? 'dock' : 'auth').catch(() => {});
  }, [phase, wizard]);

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
    ];
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') ipc.panelClose().catch(() => {}); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); un.forEach((p) => p.then((f) => f()).catch(() => {})); };
  }, [load]);

  if (!phase || !settings) return <Spinner />;
  if (wizard) return <Setup settings={settings} onDone={() => { setWizard(false); load().catch(() => {}); }} />;
  if (phase === 'setup') return <Setup settings={settings} onDone={() => load().catch(() => {})} />;
  if (phase === 'locked') return <Lock lockoutSeconds={lockout} onUnlocked={() => load().catch(() => {})} />;
  if (phase === 'login') return <WorkspaceLogin notice={expired ? 'Sesi berakhir. Silakan masuk kembali.' : null} onLoggedIn={(m) => { setExpired(false); setMe(m); setPhase('ready'); }} />;
  if (!me) return <Spinner />;

  const quickCreate = me.role !== 'member';
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        {nav.view === 'home' && <Home me={me} go={go} quickCreate={quickCreate} onMe={setMe} />}
        {nav.view === 'tasks' && <TaskList me={me} go={go} />}
        {nav.view === 'task' && nav.id && <TaskDetailView key={nav.id} id={nav.id} me={me} onBack={back} />}
        {nav.view === 'create' && (quickCreate ? <CreateTask onBack={back} onCreated={(id) => { setStack([]); setNav({ view: 'task', id }); }} /> : <TaskList me={me} go={go} />)}
        {nav.view === 'notifications' && <Notifications go={go} onMe={setMe} />}
        {nav.view === 'settings' && <SettingsScreen settings={settings} onSettings={setSettings} />}
      </div>
      <nav aria-label="Navigasi utama" className="grid grid-cols-4 border-t border-line bg-surface">
        {TABS.map((t) => {
          const active = nav.view === t.view || (t.view === 'tasks' && (nav.view === 'task' || nav.view === 'create'));
          return (
            <button key={t.view} onClick={() => tab(t.view)} aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center py-1.5 text-[11px] ${active ? 'font-semibold text-primary' : 'text-muted'}`}>
              <span aria-hidden className="text-base leading-none">{t.icon}</span>{t.label}
              {t.view === 'notifications' && me.stats.unread > 0 && <span className="sr-only"> {me.stats.unread} baru</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
