import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { DEFAULT_SHORTCUTS, ipc, errMsg, type DiagItem, type Me, type Notif, type Settings, type View } from '../lib/ipc';
import { Confirm, Empty, ErrorBox, Field, Header, Info, PinInput, Skeleton, useAsync, useBusy } from '../ui';
import { pinError } from '../lib/pin';
import { ago } from '../lib/format';
import Icon from '../components/Icon';

/* ---------------- Notifikasi ---------------- */
export function Notifications({ go, onMe }: { go: (v: View, id?: string) => void; onMe: (m: Me) => void }) {
  const n = useAsync(() => ipc.api<{ items: Notif[]; unread_count: number }>('GET', '/api/desktop/notifications?limit=30'), [], 'notifs.list');
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const refreshMe = () => ipc.refreshMe().then(onMe).catch(() => {});
  const open = (x: Notif) => {
    if (!x.read_at) ipc.api('PATCH', `/api/desktop/notifications/${x.id}/read`).then(refreshMe).catch(() => {});
    if (x.resource_type === 'task' && x.resource_id) go('task', x.resource_id);
  };
  const readAll = () => run(async () => { try { await ipc.api('POST', '/api/desktop/notifications/read-all'); n.reload(); refreshMe(); } catch (e) { setErr(errMsg(e)); } });
  const items = n.data?.items ?? [];
  const fresh = items.filter((x) => !x.read_at); const older = items.filter((x) => x.read_at);
  const unread = n.data?.unread_count ?? 0;
  const row = (x: Notif) => (
    <li key={x.id}><button onClick={() => open(x)} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors ${x.read_at ? 'hover:bg-sunken/60' : 'bg-sunken'}`}>
      <span aria-hidden className="avatar-sage h-9 w-9"><Icon name="bell" className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-ink">{x.title}</span><span className="block text-xs text-muted">{ago(x.created_at)}</span></span>
      {!x.read_at && <span className="badge bg-primary text-on-primary">Baru</span>}
    </button></li>
  );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title="Notifikasi" sub={`${unread} belum dibaca`} right={<button className="btn" disabled={busy || !unread} onClick={readAll}><Icon name="check" className="h-4 w-4" />Tandai semua dibaca</button>} />
      <div className="card scroll min-h-0 flex-1 !p-4">
        <ErrorBox msg={n.error ?? err} onRetry={n.reload} />
        {n.loading && !n.data ? <Skeleton rows={4} /> : items.length === 0 ? <Empty>Tidak ada notifikasi.</Empty> : (<>
          {fresh.length > 0 && <><p className="section-head mb-2 px-3 pt-1">Baru</p><ul className="space-y-1">{fresh.map(row)}</ul></>}
          {older.length > 0 && <><p className="section-head mb-2 mt-4 px-3">Sebelumnya</p><ul className="space-y-1">{older.map(row)}</ul></>}
        </>)}
      </div>
    </div>
  );
}

/* ---------------- Shortcut editor ---------------- */
function keyFromEvent(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl'); if (e.altKey) parts.push('Alt'); if (e.shiftKey) parts.push('Shift'); if (e.metaKey) parts.push('Super');
  let k = e.key; if (k.length === 1) k = k.toUpperCase(); else if (k === ' ') k = 'Space'; else if (k.startsWith('Arrow')) k = k.slice(5);
  parts.push(k); return parts.join('+');
}
const LABELS = {
  toggle: 'Perbesar / kecilkan Dynamic Island',
  quick_create: 'Quick Create Task (Island)',
  lock: 'Kunci Workspace',
  open_app: 'Open App (Buka Aplikasi Utama)',
  close_floating: 'Close Floating (Sembunyikan Island)',
} as const;

export function ShortcutEditor({ initial, compact = false }: { initial: Settings['shortcuts']; compact?: boolean }) {
  const [sc, setSc] = useState(initial); const [res, setRes] = useState<Record<string, string>>({}); const [ok, setOk] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const keys = Object.keys(LABELS) as (keyof typeof LABELS)[];
  const dup = (k: keyof typeof LABELS) => sc[k].enabled && keys.some((o) => o !== k && sc[o].enabled && sc[o].key.toLowerCase() === sc[k].key.toLowerCase());

  const save = () => run(async () => {
    setOk(null);
    if (keys.some(dup)) return setRes({ _: 'Ada shortcut yang bentrok satu sama lain.' });
    try {
      const r = await ipc.setShortcuts(sc); const m: Record<string, string> = {};
      r.results.forEach((x) => { if (!x.ok) m[x.action] = x.error ?? 'Gagal didaftarkan (mungkin dipakai aplikasi lain).'; });
      setRes(m); if (!Object.keys(m).length) setOk('Shortcut disimpan.');
    } catch (e) { setRes({ _: errMsg(e) }); }
  });
  const test = (k: keyof typeof LABELS) => run(async () => { try { const r = await ipc.testShortcut(sc[k].key); setRes((c) => ({ ...c, [k]: r.ok ? '' : r.error ?? 'Tidak dapat didaftarkan.' })); if (r.ok) setOk(`${sc[k].key} dapat digunakan.`); } catch (e) { setRes((c) => ({ ...c, [k]: errMsg(e) })); } });

  return (
    <div className="space-y-3">
      {keys.map((k) => (
        <div key={k} className="space-y-1">
          <label className="label" htmlFor={`sc-${k}`}>{LABELS[k]}</label>
          <div className="flex items-center gap-1">
            <input id={`sc-${k}`} readOnly className="input font-mono" value={sc[k].key} placeholder="Tekan kombinasi tombol…"
              onKeyDown={(e) => { if (e.key === 'Tab') return; e.preventDefault(); const v = keyFromEvent(e); if (v) setSc((c) => ({ ...c, [k]: { ...c[k], key: v } })); }} />
            <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" className="switch" checked={sc[k].enabled} onChange={(e) => setSc((c) => ({ ...c, [k]: { ...c[k], enabled: e.target.checked } }))} />Aktif</label>
            {!compact && <button className="btn btn-sm" disabled={busy} onClick={() => test(k)}>Uji</button>}
          </div>
          {dup(k) && <p role="alert" className="text-xs text-warn">⚠ Bentrok dengan shortcut lain di aplikasi ini.</p>}
          {res[k] && <p role="alert" className="text-xs text-bad">⚠ {res[k]}</p>}
        </div>))}
      <ErrorBox msg={res._ ?? null} /><Info msg={ok} />
      <div className="flex gap-2"><button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>Simpan shortcut</button>
        <button className="btn btn-sm" onClick={() => setSc(DEFAULT_SHORTCUTS)}>Kembalikan default</button></div>
    </div>
  );
}

/* ---------------- Pengaturan ---------------- */
const THEMES: { v: Settings['theme']; l: string }[] = [{ v: 'light', l: 'Terang' }, { v: 'dark', l: 'Gelap' }, { v: 'system', l: 'Ikuti sistem' }];

function ChangePin() {
  const [cur, setCur] = useState(''); const [np, setNp] = useState(''); const [np2, setNp2] = useState('');
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const change = (e: FormEvent) => { e.preventDefault(); setErr(null); setOk(null);
    const pe = pinError(np); if (pe) return setErr(pe); if (np !== np2) return setErr('Konfirmasi PIN tidak sama.');
    run(async () => { try { await ipc.changePassword(cur, np); setCur(''); setNp(''); setNp2(''); setOk('PIN diubah.'); } catch (x) { setErr(errMsg(x)); } }); };
  return (
    <form onSubmit={change} className="mt-3 space-y-3 rounded-2xl bg-sunken p-4"><ErrorBox msg={err} /><Info msg={ok} />
      <Field label="PIN saat ini" id="cp"><PinInput id="cp" free value={cur} onChange={setCur} autoComplete="current-password" /></Field>
      <Field label="PIN baru (4–8 angka)" id="n1"><PinInput id="n1" value={np} onChange={setNp} autoComplete="new-password" /></Field>
      <Field label="Konfirmasi PIN baru" id="n2"><PinInput id="n2" value={np2} onChange={setNp2} autoComplete="new-password" /></Field>
      <button className="btn btn-primary btn-sm" disabled={busy || !cur || !np}>Ubah PIN</button></form>
  );
}
function RecoveryCode() {
  const [rpw, setRpw] = useState(''); const [code, setCode] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const regen = (e: FormEvent) => { e.preventDefault(); setErr(null);
    run(async () => { try { setCode((await ipc.regenerateRecovery(rpw)).recovery_code); setRpw(''); } catch (x) { setErr(errMsg(x)); } }); };
  return (
    <form onSubmit={regen} className="mt-3 space-y-3 rounded-2xl bg-sunken p-4"><ErrorBox msg={err} />
      <Field label="Konfirmasi dengan PIN" id="rp"><PinInput id="rp" free value={rpw} onChange={setRpw} /></Field>
      <button className="btn btn-sm" disabled={busy || !rpw}>Buat kode baru</button>
      {code && <><div className="select-all break-all rounded-xl bg-primary-soft p-3 text-center font-mono text-primary-dark">{code}</div><p className="text-xs font-medium text-warn">Simpan sekarang — kode tidak ditampilkan lagi.</p><button type="button" className="btn btn-sm" onClick={() => setCode(null)}>Sudah disimpan</button></>}</form>
  );
}

const CardHead = ({ title, sub }: { title: string; sub?: string }) => (
  <div className="mb-3"><h2 className="text-[15px] font-semibold text-ink">{title}</h2>{sub && <p className="text-xs text-muted">{sub}</p>}</div>
);

export function SettingsScreen({ settings, onSettings, me, offline }: { settings: Settings; onSettings: (s: Settings) => void; me: Me; offline: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  const [panel, setPanel] = useState<'pin' | 'recovery' | null>(null);
  const [confirm, setConfirm] = useState<'lock' | 'logout' | null>(null);
  const isl = settings.island;
  const save = (patch: Partial<Settings>) => ipc.saveSettings(patch).then(onSettings).catch((e) => setErr(errMsg(e)));
  const saveIsland = (island: Partial<Settings['island']>) => ipc.saveSettings({ island }).then(onSettings).catch((e) => setErr(errMsg(e)));
  const role = me.role === 'leader' ? 'Leader' : me.role === 'management' ? 'Management' : 'Member';
  return (
    <div className="flex h-full min-h-0 flex-col"><Header title="Pengaturan" sub="Aplikasi, keamanan, dan koneksi" />
      <div className="scroll min-h-0 flex-1 pr-1">
        <ErrorBox msg={err} />
        <div className="grid items-start gap-4 pb-2 min-[900px]:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <section className="card"><CardHead title="Tampilan" sub="Tema dan perilaku aplikasi" />
              <div className="flex items-center justify-between gap-3 pb-2"><span className="text-sm text-ink">Tema</span>
                <div role="group" aria-label="Tema tampilan" className="seg">{THEMES.map((t) => <button key={t.v} type="button" aria-pressed={settings.theme === t.v} onClick={() => save({ theme: t.v })}>{t.l}</button>)}</div></div>
              <ul>
                <Row id="g-exp" label="Buka panel otomatis setelah login" checked={settings.start_expanded} onChange={(v) => save({ start_expanded: v })} />
                <Row id="g-not" label="Tampilkan judul task di notifikasi desktop" hint="Matikan bila komputer dipakai bersama." checked={settings.notif_show_detail} onChange={(v) => save({ notif_show_detail: v })} />
              </ul></section>
            <section className="card"><CardHead title="Island & Bubble" sub="Cara ringkasan tampil di layar" />
              <ul>
                <Row id="g-bub" label="Tampilkan island / bubble di layar" checked={settings.bubble_visible} onChange={(v) => save({ bubble_visible: v })} />
                <li className="flex items-center justify-between gap-3 border-b border-line py-3.5"><span className="text-sm font-medium text-ink">Mode</span>
                  <div role="group" aria-label="Mode tampilan" className="seg">{([['island', 'Dynamic Island'], ['bubble', 'Floating Bubble']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={isl.display_mode === v} onClick={() => saveIsland({ display_mode: v })}>{l}</button>)}</div></li>
                <Row id="g-beh" label="Perilaku" hint="Otomatis — melebar saat ada task atau notifikasi" checked={isl.behavior === 'auto'} onChange={(v) => saveIsland({ behavior: v ? 'auto' : 'compact' })} />
                <Row id="g-snap" label="Smart Snap panel" checked={settings.window.snap_enabled} onChange={(v) => { ipc.saveSettings({ window: { snap_enabled: v } }).then(onSettings).catch((x) => setErr(errMsg(x))); }} />
              </ul></section>
          </div>
          <div className="min-w-0 space-y-4">
            <section className="card"><CardHead title="Keamanan" sub="PIN melindungi aplikasi di komputer ini" />
              <div className="flex flex-wrap gap-2">
                <button className="btn" aria-expanded={panel === 'pin'} onClick={() => setPanel(panel === 'pin' ? null : 'pin')}>Ubah PIN</button>
                <button className="btn" aria-expanded={panel === 'recovery'} onClick={() => setPanel(panel === 'recovery' ? null : 'recovery')}>Recovery Code</button>
                <button className="btn !bg-primary-soft" onClick={() => setConfirm('lock')}><Icon name="lock" className="h-4 w-4" />Lock Now</button>
              </div>
              {confirm === 'lock' && <div className="mt-3"><Confirm text="Kunci aplikasi sekarang?" yesLabel="Kunci" onNo={() => setConfirm(null)} onYes={() => ipc.lockNow().catch((e) => setErr(errMsg(e)))} /></div>}
              {panel === 'pin' && <ChangePin />}{panel === 'recovery' && <RecoveryCode />}</section>
            <section className="card"><CardHead title="Shortcut" sub="Buka panel dengan satu kombinasi tombol" /><ShortcutEditor initial={settings.shortcuts} /></section>
            <section className="card"><CardHead title="Koneksi & akun" sub={`${me.workspace.name} · ${role}`} />
              <div className="flex items-center justify-between gap-3 py-2"><div><p className="text-sm font-medium text-ink">Status koneksi</p><p className="text-xs text-muted">{offline ? 'Tidak dapat menjangkau server' : 'Sesi tetap aktif — tidak perlu login ulang'}</p></div>
                <span className={`flex shrink-0 items-center gap-1.5 text-sm font-medium ${offline ? 'text-warn' : 'text-primary-dark'}`}><i aria-hidden className={`h-2 w-2 rounded-full ${offline ? 'bg-warn' : 'bg-primary'}`} />{offline ? 'Offline' : 'Terhubung'}</span></div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2"><span className="text-sm font-medium text-ink">Workspace Logout</span>
                <span className="flex gap-2"><button className="btn btn-sm" onClick={() => ipc.openWeb().catch(() => {})}><Icon name="external" className="h-3.5 w-3.5" />Buka di web</button>
                  <button className="btn" onClick={() => setConfirm('logout')}><Icon name="power" className="h-4 w-4" />Keluar dari Workspace</button></span></div>
              {confirm === 'logout' && <div className="mt-3"><Confirm text="Keluar dari akun Workspace? Anda perlu login lagi." yesLabel="Keluar" onNo={() => setConfirm(null)} onYes={() => ipc.wsLogout().catch((e) => setErr(errMsg(e)))} /></div>}</section>
          </div>
        </div>
        <details className="card mb-2 mt-2"><summary className="cursor-pointer text-sm font-semibold text-ink">Pengaturan lanjutan (island detail & pemecahan masalah)</summary>
          <div className="mt-4 space-y-6"><IslandPrefs settings={settings} onSettings={onSettings} /><Troubleshooting /></div></details>
      </div>
    </div>
  );
}

/** Switch row (website NotifToggles look). Keeps a real checkbox so labels/keyboard behave natively. */
function Row({ label, hint, checked, onChange, id }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; id: string }) {
  return (
    <li className="flex items-center justify-between gap-4 border-b border-line py-3.5 last:border-b-0">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer"><span className="block text-sm font-medium text-ink">{label}</span>{hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}</label>
      <input id={id} type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </li>
  );
}

function IslandPrefs({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const isl = settings.island;
  const saveIsland = (island: Partial<Settings['island']>) => ipc.saveSettings({ island }).then(onSettings).catch((e) => setErr(errMsg(e)));
  const toggle = (k: 'always_on_top' | 'auto_collapse' | 'stealth' | 'show_clock' | 'show_task_indicator' | 'show_notification_count' | 'animation_enabled' | 'expand_on_hover' | 'clock_24h', label: string, hint?: string) => (
    <Row id={`ip-${k}`} label={label} hint={hint} checked={isl[k]} onChange={(v) => saveIsland({ [k]: v })} />
  );
  const num = (k: 'auto_collapse_delay' | 'opacity' | 'expanded_width' | 'expanded_height', label: string, min: number, max: number, step: number, fmt: (v: number) => string) => (
    <li className="py-3.5"><Field label={`${label}: ${fmt(isl[k])}`} id={`ip-${k}`}>
      <input id={`ip-${k}`} type="range" className="w-full" min={min} max={max} step={step} value={isl[k]} onChange={(e) => saveIsland({ [k]: Number(e.target.value) })} />
    </Field></li>
  );
  return (
    <div className="space-y-4"><ErrorBox msg={err} />
      <section className="card space-y-4">
        <Field label="Tampilan" id="idm"><select id="idm" className="input" value={isl.display_mode} onChange={(e) => saveIsland({ display_mode: e.target.value as 'island' | 'bubble' })}>
          <option value="island">Dynamic Island — kapsul di atas layar</option><option value="bubble">Floating Bubble — tombol bulat</option></select></Field>
        <Field label="Perilaku island" id="ib"><select id="ib" className="input" value={isl.behavior} onChange={(e) => saveIsland({ behavior: e.target.value as 'auto' | 'compact' })}>
          <option value="auto">Otomatis — melebar saat ada task atau notifikasi</option><option value="compact">Selalu ringkas — hanya jam dan titik indikator</option></select></Field>
      </section>
      <section className="card"><ul>
        {toggle('stealth', 'Mode stealth', 'Kapsul transparan saat tidak aktif dan muncul lagi ketika kursor di atasnya.')}
        {toggle('always_on_top', 'Selalu di atas jendela lain')}
        {toggle('auto_collapse', 'Ciutkan otomatis', 'Panel kembali ke ukuran ringkas bila kursor menjauh. Tidak berlaku saat mengunggah, mengisi Tugas Baru, atau di layar Selesaikan Tugas.')}
        {isl.auto_collapse && num('auto_collapse_delay', 'Jeda ciut otomatis', 3, 120, 1, (v) => `${v} dtk`)}
        {num('expanded_width', 'Lebar panel expanded', 440, 900, 20, (v) => `${v} px`)}
        {num('expanded_height', 'Tinggi panel expanded', 360, 720, 20, (v) => `${v} px`)}
        {num('opacity', 'Transparansi island', 0.4, 1, 0.05, (v) => `${Math.round(v * 100)}% opak`)}
      </ul></section>
      <section className="card"><ul>
        {toggle('show_clock', 'Tampilkan jam')}
        {toggle('clock_24h', 'Format 24 jam')}
        {toggle('show_task_indicator', 'Tampilkan indikator task')}
        {toggle('show_notification_count', 'Tampilkan jumlah notifikasi', 'Mode ringkas selalu memakai titik tanpa angka.')}
        {toggle('expand_on_hover', 'Perluas saat kursor di atas island', 'Pratinjau ringkas saat kursor di atas island. Klik island untuk membuka panel tugas.')}
        {toggle('animation_enabled', 'Animasi', 'Mengikuti preferensi “reduce motion” sistem bila aktif.')}
        <Row id="ip-snap" label="Smart Snap panel" hint="Panel menempel ke tepi layar saat dilepas dekat tepi. Posisi dan ukuran panel diingat otomatis." checked={settings.window.snap_enabled}
          onChange={(v) => { ipc.saveSettings({ window: { snap_enabled: v } }).then(onSettings).catch((x) => setErr(errMsg(x))); }} />
      </ul></section>
    </div>
  );
}

type Action = 'reload' | 'restart' | 'reconnect' | 'cache' | 'diag' | 'logs';
function Troubleshooting() {
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [out, setOut] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [diag, setDiag] = useState<DiagItem[] | null>(null);
  const ver = useAsync(() => ipc.appVersion(), []);
  const { busy, run } = useBusy();
  const exec = (a: Action) => { setConfirm(null); setErr(null); setOut(null); run(async () => { try {
    if (a === 'reload') await ipc.reloadInterface();
    if (a === 'restart') await ipc.restartApp();
    if (a === 'reconnect') { const r = await ipc.reconnectBackend(); r.ok ? setOut(`Backend terhubung (${r.latency_ms} ms).`) : setErr('Backend tidak dapat dijangkau.'); }
    if (a === 'cache') { const r = await ipc.clearCache(); setOut(`Cache sementara dibersihkan (${Math.round(r.cleared_bytes / 1024)} KB). Data server tidak terpengaruh.`); }
    if (a === 'diag') setDiag((await ipc.runDiagnostics()).items);
    if (a === 'logs') { const r = await ipc.exportLogs(); setOut(r ? `Log disimpan di ${r.path}` : 'Ekspor dibatalkan.'); }
  } catch (e) { setErr(errMsg(e)); } }); };
  const ask = (a: Action) => (a === 'reload' || a === 'restart' || a === 'cache' ? setConfirm(a) : exec(a));
  const Item = ({ a, label, desc }: { a: Action; label: string; desc: string }) => (
    <button className="card block w-full text-left transition-colors hover:border-primary disabled:opacity-40" disabled={busy} onClick={() => ask(a)}><span className="text-sm font-medium text-ink">{label}</span><br /><span className="text-xs text-muted">{desc}</span></button>);
  const TEXT: Partial<Record<Action, string>> = { reload: 'Muat ulang antarmuka? Data server tidak berubah.', restart: 'Restart aplikasi? Anda perlu memasukkan PIN dan login Workspace lagi.', cache: 'Hapus cache sementara? PIN, recovery code, dan data server tidak dihapus.' };
  return (
    <div className="space-y-2"><h2 className="mb-1 text-base font-semibold">Workspace Troubleshooting</h2>
      <ErrorBox msg={err} /><Info msg={out} />
      {confirm && <Confirm text={TEXT[confirm]!} onNo={() => setConfirm(null)} onYes={() => exec(confirm)} />}
      <p className="section-head !mt-4 mb-2">Application</p><Item a="reload" label="Reload Interface" desc="Untuk UI yang tidak merespons atau tampil rusak." /><Item a="restart" label="Restart Application" desc="Untuk shortcut/bubble yang bermasalah." />
      <p className="section-head !mt-4 mb-2">Connection</p><Item a="reconnect" label="Check / Reconnect Backend" desc="Periksa dan bangun ulang koneksi ke server." />
      <p className="section-head !mt-4 mb-2">Maintenance</p><Item a="cache" label="Clear Temporary Cache" desc="Hapus cache sementara yang aman." /><Item a="diag" label="Run Diagnostics" desc="Periksa versi, backend, autentikasi, shortcut, dan konfigurasi." />
      {diag && <ul className="card space-y-1.5 text-sm" aria-label="Hasil diagnostik">{diag.map((d) => <li key={d.name} className="flex gap-2"><span aria-hidden>{d.status === 'ok' ? '✓' : d.status === 'warn' ? '⚠' : '✕'}</span><span className="sr-only">{d.status}</span><span className="font-medium">{d.name}</span><span className="text-xs text-muted">{d.detail}</span></li>)}</ul>}
      <p className="section-head !mt-4 mb-2">Support</p><Item a="logs" label="Export Error Logs" desc="Simpan log (tanpa password/token) untuk debugging." />
      <p className="text-xs text-muted">Versi aplikasi {ver.data?.app ?? '…'} · Tauri {ver.data?.tauri ?? '…'}</p>
      <button className="btn btn-danger w-full" onClick={() => ipc.quitApp().catch((e) => setErr(errMsg(e)))}>Keluar dari Workspace</button>
    </div>
  );
}
