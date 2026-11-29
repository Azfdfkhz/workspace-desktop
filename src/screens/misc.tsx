import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { DEFAULT_SHORTCUTS, ipc, errMsg, type DiagItem, type Me, type Notif, type Settings, type View } from '../lib/ipc';
import { Confirm, Empty, ErrorBox, Field, Header, Info, PinInput, Spinner, fmtDate, useAsync, useBusy } from '../ui';
import { pinError } from '../lib/pin';

/* ---------------- Notifications ---------------- */
export function Notifications({ go, onMe }: { go: (v: View, id?: string) => void; onMe: (m: Me) => void }) {
  const n = useAsync(() => ipc.api<{ items: Notif[]; unread_count: number }>('GET', '/api/desktop/notifications?limit=30'), []);
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const refreshMe = () => ipc.refreshMe().then(onMe).catch(() => {});
  const open = (x: Notif) => {
    if (!x.read_at) ipc.api('PATCH', `/api/desktop/notifications/${x.id}/read`).then(refreshMe).catch(() => {});
    if (x.resource_type === 'task' && x.resource_id) go('task', x.resource_id);
  };
  const readAll = () => run(async () => { try { await ipc.api('POST', '/api/desktop/notifications/read-all'); n.reload(); refreshMe(); } catch (e) { setErr(errMsg(e)); } });
  return (
    <div className="flex h-full flex-col">
      <Header title="Notifikasi" right={<button className="btn btn-sm" disabled={busy || !n.data?.unread_count} onClick={readAll}>Tandai semua dibaca</button>} />
      <div className="scroll min-h-0 flex-1 space-y-2 p-3">
        <ErrorBox msg={n.error ?? err} onRetry={n.reload} />
        {n.loading && !n.data ? <Spinner /> : n.data?.items.length === 0 ? <Empty>Tidak ada notifikasi.</Empty> : n.data?.items.map((x) => (
          <button key={x.id} onClick={() => open(x)} className={`card w-full text-left hover:border-primary ${x.read_at ? '' : 'border-primary/50 bg-primary-light'}`}>
            <p className="font-medium">{!x.read_at && <span className="mr-1 text-primary">● Baru ·</span>}{x.title}</p><p className="text-xs text-muted">{fmtDate(x.created_at)}</p>
          </button>))}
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
    <div className="space-y-2">
      {keys.map((k) => (
        <div key={k} className="space-y-1">
          <label className="label" htmlFor={`sc-${k}`}>{LABELS[k]}</label>
          <div className="flex items-center gap-1">
            <input id={`sc-${k}`} readOnly className="input font-mono" value={sc[k].key} placeholder="Tekan kombinasi tombol…"
              onKeyDown={(e) => { if (e.key === 'Tab') return; e.preventDefault(); const v = keyFromEvent(e); if (v) setSc((c) => ({ ...c, [k]: { ...c[k], key: v } })); }} />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={sc[k].enabled} onChange={(e) => setSc((c) => ({ ...c, [k]: { ...c[k], enabled: e.target.checked } }))} />Aktif</label>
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

/* ---------------- Settings ---------------- */
type Tab = 'general' | 'island' | 'shortcut' | 'security' | 'app';
export function SettingsScreen({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [tab, setTab] = useState<Tab>('general');
  const tabs: [Tab, string][] = [['general', 'Umum'], ['island', 'Island'], ['shortcut', 'Shortcut'], ['security', 'Keamanan'], ['app', 'Aplikasi']];
  return (
    <div className="flex h-full flex-col"><Header title="Pengaturan" />
      <div role="tablist" className="grid grid-cols-5 gap-1 p-2">{tabs.map(([t, l]) => (
        <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-lg py-1 text-xs font-medium ${tab === t ? 'bg-primary text-white' : 'text-muted'}`}>{l}</button>))}</div>
      <div className="scroll min-h-0 flex-1 space-y-3 p-3 pt-1">
        {tab === 'general' && <General settings={settings} onSettings={onSettings} />}
        {tab === 'island' && <IslandPrefs settings={settings} onSettings={onSettings} />}
        {tab === 'shortcut' && <ShortcutEditor initial={settings.shortcuts} />}
        {tab === 'security' && <Security />}
        {tab === 'app' && <Troubleshooting />}
      </div>
    </div>
  );
}

function General({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const save = (patch: Partial<Settings>) => ipc.saveSettings(patch).then(onSettings).catch((e) => setErr(errMsg(e)));
  return (
    <div className="space-y-3"><ErrorBox msg={err} />
      <Field label="Tema" id="th"><select id="th" className="input" value={settings.theme} onChange={(e) => save({ theme: e.target.value as Settings['theme'] })}><option value="system">Ikuti sistem</option><option value="light">Terang</option><option value="dark">Gelap</option></select></Field>
      <label className="flex items-center gap-2"><input type="checkbox" checked={settings.bubble_visible} onChange={(e) => save({ bubble_visible: e.target.checked })} />Tampilkan island / bubble di layar</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={settings.start_expanded} onChange={(e) => save({ start_expanded: e.target.checked })} />Buka panel otomatis setelah login</label>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={settings.notif_show_detail} onChange={(e) => save({ notif_show_detail: e.target.checked })} /><span>Tampilkan judul task di notifikasi desktop<br /><span className="text-xs text-muted">Matikan bila komputer dipakai bersama.</span></span></label>
      <p className="text-xs text-muted">Server: {settings.server_url ?? '—'} · Launch saat startup belum tersedia.</p>
    </div>
  );
}

function IslandPrefs({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const isl = settings.island;
  const saveIsland = (island: Partial<Settings['island']>) => ipc.saveSettings({ island }).then(onSettings).catch((e) => setErr(errMsg(e)));
  const toggle = (k: 'always_on_top' | 'auto_collapse' | 'stealth' | 'show_clock' | 'show_task_indicator' | 'show_notification_count' | 'animation_enabled' | 'expand_on_hover' | 'clock_24h', label: string, hint?: string) => (
    <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={isl[k]} onChange={(e) => saveIsland({ [k]: e.target.checked })} />
      <span>{label}{hint && <><br /><span className="text-xs text-muted">{hint}</span></>}</span></label>
  );
  const num = (k: 'auto_collapse_delay' | 'opacity' | 'expanded_width' | 'expanded_height', label: string, min: number, max: number, step: number, fmt: (v: number) => string) => (
    <Field label={`${label}: ${fmt(isl[k])}`} id={`ip-${k}`}>
      <input id={`ip-${k}`} type="range" className="w-full" min={min} max={max} step={step} value={isl[k]} onChange={(e) => saveIsland({ [k]: Number(e.target.value) })} />
    </Field>
  );
  return (
    <div className="space-y-3"><ErrorBox msg={err} />
      <Field label="Tampilan" id="idm"><select id="idm" className="input" value={isl.display_mode} onChange={(e) => saveIsland({ display_mode: e.target.value as 'island' | 'bubble' })}>
        <option value="island">Dynamic Island — kapsul di atas layar</option><option value="bubble">Floating Bubble — tombol bulat</option></select></Field>
      {toggle('stealth', 'Mode stealth', 'Kapsul transparan saat tidak aktif dan muncul lagi ketika kursor di atasnya.')}
      {toggle('always_on_top', 'Selalu di atas jendela lain')}
      {toggle('auto_collapse', 'Ciutkan otomatis', 'Panel kembali ke ukuran ringkas bila kursor menjauh. Tidak berlaku saat mengunggah, mengisi Tugas Baru, atau di layar Selesaikan Tugas.')}
      {isl.auto_collapse && num('auto_collapse_delay', 'Jeda ciut otomatis', 3, 120, 1, (v) => `${v} dtk`)}
      {num('expanded_width', 'Lebar panel expanded', 440, 900, 20, (v) => `${v} px`)}
      {num('expanded_height', 'Tinggi panel expanded', 360, 720, 20, (v) => `${v} px`)}
      {num('opacity', 'Transparansi island', 0.4, 1, 0.05, (v) => `${Math.round(v * 100)}% opak`)}
      <hr className="border-line" />
      <Field label="Perilaku island" id="ib"><select id="ib" className="input" value={isl.behavior} onChange={(e) => saveIsland({ behavior: e.target.value as 'auto' | 'compact' })}>
        <option value="auto">Otomatis — melebar saat ada task atau notifikasi</option><option value="compact">Selalu ringkas — hanya jam dan titik indikator</option></select></Field>
      {toggle('show_clock', 'Tampilkan jam')}
      {toggle('clock_24h', 'Format 24 jam')}
      {toggle('show_task_indicator', 'Tampilkan indikator task')}
      {toggle('show_notification_count', 'Tampilkan jumlah notifikasi', 'Mode ringkas selalu memakai titik tanpa angka.')}
      {toggle('expand_on_hover', 'Perluas saat kursor di atas island', 'Pratinjau ringkas saat kursor di atas island. Klik island untuk membuka panel tugas.')}
      {toggle('animation_enabled', 'Animasi', 'Mengikuti preferensi “reduce motion” sistem bila aktif.')}
      <hr className="border-line" />
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={settings.window.snap_enabled} onChange={(e) => ipc.saveSettings({ window: { snap_enabled: e.target.checked } }).then(onSettings).catch((x) => setErr(errMsg(x)))} />
        <span>Smart Snap panel<br /><span className="text-xs text-muted">Panel menempel ke tepi layar saat dilepas dekat tepi. Posisi dan ukuran panel diingat otomatis.</span></span></label>
      
    </div>
  );
}

function Security() {
  const [cur, setCur] = useState(''); const [np, setNp] = useState(''); const [np2, setNp2] = useState('');
  const [rpw, setRpw] = useState(''); const [code, setCode] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null); const [confirm, setConfirm] = useState<'lock' | 'logout' | null>(null);
  const { busy, run } = useBusy();
  const change = (e: FormEvent) => { e.preventDefault(); setErr(null); setOk(null);
    const pe = pinError(np); if (pe) return setErr(pe); if (np !== np2) return setErr('Konfirmasi PIN tidak sama.');
    run(async () => { try { await ipc.changePassword(cur, np); setCur(''); setNp(''); setNp2(''); setOk('PIN diubah.'); } catch (x) { setErr(errMsg(x)); } }); };
  const regen = (e: FormEvent) => { e.preventDefault(); setErr(null); setOk(null);
    run(async () => { try { setCode((await ipc.regenerateRecovery(rpw)).recovery_code); setRpw(''); } catch (x) { setErr(errMsg(x)); } }); };
  return (
    <div className="space-y-4"><ErrorBox msg={err} /><Info msg={ok} />
      <div className="flex gap-2"><button className="btn flex-1" onClick={() => setConfirm('lock')}>🔒 Lock Now</button><button className="btn btn-danger flex-1" onClick={() => setConfirm('logout')}>Workspace Logout</button></div>
      {confirm === 'lock' && <Confirm text="Kunci aplikasi sekarang?" yesLabel="Kunci" onNo={() => setConfirm(null)} onYes={() => ipc.lockNow().catch((e) => setErr(errMsg(e)))} />}
      {confirm === 'logout' && <Confirm text="Keluar dari akun Workspace? Anda perlu login lagi." yesLabel="Keluar" onNo={() => setConfirm(null)} onYes={() => ipc.wsLogout().catch((e) => setErr(errMsg(e)))} />}
      <form onSubmit={change} className="card space-y-2"><h3 className="font-semibold">Ubah PIN</h3>
        <Field label="PIN saat ini" id="cp"><PinInput id="cp" free value={cur} onChange={setCur} autoComplete="current-password" /></Field>
        <Field label="PIN baru (4–8 angka)" id="n1"><PinInput id="n1" value={np} onChange={setNp} autoComplete="new-password" /></Field>
        <Field label="Konfirmasi PIN baru" id="n2"><PinInput id="n2" value={np2} onChange={setNp2} autoComplete="new-password" /></Field>
        <button className="btn btn-primary btn-sm" disabled={busy || !cur || !np}>Ubah PIN</button></form>
      <form onSubmit={regen} className="card space-y-2"><h3 className="font-semibold">Atur ulang Recovery Code</h3>
        <Field label="Konfirmasi dengan PIN" id="rp"><PinInput id="rp" free value={rpw} onChange={setRpw} /></Field>
        <button className="btn btn-sm" disabled={busy || !rpw}>Buat kode baru</button>
        {code && <><div className="select-all break-all rounded-xl bg-primary-light p-2 text-center font-mono">{code}</div><p className="text-xs text-warn">Simpan sekarang — kode tidak ditampilkan lagi.</p><button type="button" className="btn btn-sm" onClick={() => setCode(null)}>Sudah disimpan</button></>}</form>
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
    <button className="card w-full text-left hover:border-primary" disabled={busy} onClick={() => ask(a)}><span className="font-medium">{label}</span><br /><span className="text-xs text-muted">{desc}</span></button>);
  const TEXT: Partial<Record<Action, string>> = { reload: 'Muat ulang antarmuka? Data server tidak berubah.', restart: 'Restart aplikasi? Anda perlu memasukkan PIN dan login Workspace lagi.', cache: 'Hapus cache sementara? PIN, recovery code, dan data server tidak dihapus.' };
  return (
    <div className="space-y-2"><h3 className="font-semibold">Workspace Troubleshooting</h3>
      <ErrorBox msg={err} /><Info msg={out} />
      {confirm && <Confirm text={TEXT[confirm]!} onNo={() => setConfirm(null)} onYes={() => exec(confirm)} />}
      <p className="label">Application</p><Item a="reload" label="Reload Interface" desc="Untuk UI yang tidak merespons atau tampil rusak." /><Item a="restart" label="Restart Application" desc="Untuk shortcut/bubble yang bermasalah." />
      <p className="label">Connection</p><Item a="reconnect" label="Check / Reconnect Backend" desc="Periksa dan bangun ulang koneksi ke server." />
      <p className="label">Maintenance</p><Item a="cache" label="Clear Temporary Cache" desc="Hapus cache sementara yang aman." /><Item a="diag" label="Run Diagnostics" desc="Periksa versi, backend, autentikasi, shortcut, dan konfigurasi." />
      {diag && <ul className="card space-y-1" aria-label="Hasil diagnostik">{diag.map((d) => <li key={d.name} className="flex gap-2"><span aria-hidden>{d.status === 'ok' ? '✓' : d.status === 'warn' ? '⚠' : '✕'}</span><span className="sr-only">{d.status}</span><span className="font-medium">{d.name}</span><span className="text-xs text-muted">{d.detail}</span></li>)}</ul>}
      <p className="label">Support</p><Item a="logs" label="Export Error Logs" desc="Simpan log (tanpa password/token) untuk debugging." />
      <p className="text-xs text-muted">Versi aplikasi {ver.data?.app ?? '…'} · Tauri {ver.data?.tauri ?? '…'}</p>
      <button className="btn btn-danger w-full" onClick={() => ipc.quitApp().catch((e) => setErr(errMsg(e)))}>Keluar dari Workspace</button>
    </div>
  );
}
