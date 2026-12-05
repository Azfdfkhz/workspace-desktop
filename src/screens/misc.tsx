import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { DEFAULT_SHORTCUTS, ipc, errMsg, type DiagItem, type Me, type Notif, type Settings, type View } from '../lib/ipc';
import { Confirm, Empty, ErrorBox, Field, Header, Info, PinInput, Spinner, fmtDate, useAsync, useBusy } from '../ui';
import { pinError } from '../lib/pin';
import Icon from '../components/Icon';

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
      <Header title="Notifikasi" right={<button className="btn" disabled={busy || !n.data?.unread_count} onClick={readAll}>Tandai semua dibaca</button>} />
      <div className="scroll min-h-0 flex-1 space-y-2 pr-1">
        <ErrorBox msg={n.error ?? err} onRetry={n.reload} />
        {n.loading && !n.data ? <Spinner /> : n.data?.items.length === 0 ? <Empty>Tidak ada notifikasi.</Empty> : n.data?.items.map((x) => (
          <button key={x.id} onClick={() => open(x)} className={`card block w-full text-left text-sm transition-colors hover:border-primary ${x.read_at ? '' : 'border-primary/40 bg-primary-light'}`}>
            <p className="font-medium text-ink">{!x.read_at && <span className="mr-1 text-primary">● Baru ·</span>}{x.title}</p><p className="text-xs text-muted">{fmtDate(x.created_at)}</p>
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

/* ---------------- Settings ---------------- */
type Tab = 'general' | 'island' | 'shortcut' | 'security' | 'app';
export function SettingsScreen({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [tab, setTab] = useState<Tab>('general');
  const tabs: [Tab, string][] = [['general', 'Umum'], ['island', 'Island'], ['shortcut', 'Shortcut'], ['security', 'Keamanan'], ['app', 'Aplikasi']];
  return (
    <div className="flex h-full flex-col"><Header title="Pengaturan" />
      <div role="tablist" className="mb-6 flex flex-none justify-center gap-1 overflow-x-auto border-b border-line">{tabs.map(([t, l]) => (
        <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
          className={`-mb-px inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors ${tab === t ? 'border-primary-deep text-primary-deep' : 'border-transparent text-muted hover:text-ink'}`}>{l}</button>))}</div>
      <div className="scroll min-h-0 flex-1 pr-1">
        <div className="mx-auto max-w-2xl space-y-4">
          {tab === 'general' && <General settings={settings} onSettings={onSettings} />}
          {tab === 'island' && <IslandPrefs settings={settings} onSettings={onSettings} />}
          {tab === 'shortcut' && <section className="card"><ShortcutEditor initial={settings.shortcuts} /></section>}
          {tab === 'security' && <Security />}
          {tab === 'app' && <Troubleshooting />}
        </div>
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

const THEMES: { v: Settings['theme']; l: string; bg: string }[] = [
  { v: 'light', l: 'Terang', bg: 'linear-gradient(#F1F3F0,#F1F3F0)' }, { v: 'dark', l: 'Gelap', bg: 'linear-gradient(#16302B,#16302B)' },
  { v: 'system', l: 'Ikuti sistem', bg: 'linear-gradient(90deg,#F1F3F0 50%,#16302B 50%)' },
];
function General({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const save = (patch: Partial<Settings>) => ipc.saveSettings(patch).then(onSettings).catch((e) => setErr(errMsg(e)));
  return (
    <div className="space-y-4"><ErrorBox msg={err} />
      <section className="card"><h2 className="mb-3">Tema</h2>
        <div role="group" aria-label="Tema tampilan" className="grid grid-cols-3 gap-3">{THEMES.map((t) => (
          <button key={t.v} type="button" onClick={() => save({ theme: t.v })} aria-pressed={settings.theme === t.v}
            className={`rounded-2xl border p-2.5 text-left transition-colors ${settings.theme === t.v ? 'border-primary-deep ring-1 ring-primary-deep' : 'border-line hover:border-line-strong'}`}>
            <span aria-hidden className="mb-2 block h-12 rounded-xl border border-line" style={{ background: t.bg }} /><span className="block px-0.5 text-xs font-semibold text-ink">{t.l}</span></button>))}</div></section>
      <section className="card"><ul>
        <Row id="g-bub" label="Tampilkan island / bubble di layar" checked={settings.bubble_visible} onChange={(v) => save({ bubble_visible: v })} />
        <Row id="g-exp" label="Buka panel otomatis setelah login" checked={settings.start_expanded} onChange={(v) => save({ start_expanded: v })} />
        <Row id="g-not" label="Tampilkan judul task di notifikasi desktop" hint="Matikan bila komputer dipakai bersama." checked={settings.notif_show_detail} onChange={(v) => save({ notif_show_detail: v })} />
      </ul></section>
      <p className="text-center text-xs text-muted">Server: {settings.server_url ?? '—'} · Launch saat startup belum tersedia.</p>
    </div>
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
      <div className="flex gap-2"><button className="btn flex-1" onClick={() => setConfirm('lock')}><Icon name="lock" className="h-4 w-4" />Lock Now</button><button className="btn btn-danger flex-1" onClick={() => setConfirm('logout')}>Workspace Logout</button></div>
      {confirm === 'lock' && <Confirm text="Kunci aplikasi sekarang?" yesLabel="Kunci" onNo={() => setConfirm(null)} onYes={() => ipc.lockNow().catch((e) => setErr(errMsg(e)))} />}
      {confirm === 'logout' && <Confirm text="Keluar dari akun Workspace? Anda perlu login lagi." yesLabel="Keluar" onNo={() => setConfirm(null)} onYes={() => ipc.wsLogout().catch((e) => setErr(errMsg(e)))} />}
      <form onSubmit={change} className="card space-y-3"><h2>Ubah PIN</h2>
        <Field label="PIN saat ini" id="cp"><PinInput id="cp" free value={cur} onChange={setCur} autoComplete="current-password" /></Field>
        <Field label="PIN baru (4–8 angka)" id="n1"><PinInput id="n1" value={np} onChange={setNp} autoComplete="new-password" /></Field>
        <Field label="Konfirmasi PIN baru" id="n2"><PinInput id="n2" value={np2} onChange={setNp2} autoComplete="new-password" /></Field>
        <button className="btn btn-primary btn-sm" disabled={busy || !cur || !np}>Ubah PIN</button></form>
      <form onSubmit={regen} className="card space-y-3"><h2>Atur ulang Recovery Code</h2>
        <Field label="Konfirmasi dengan PIN" id="rp"><PinInput id="rp" free value={rpw} onChange={setRpw} /></Field>
        <button className="btn btn-sm" disabled={busy || !rpw}>Buat kode baru</button>
        {code && <><div className="select-all break-all rounded-xl bg-primary-soft p-3 text-center font-mono text-primary-dark">{code}</div><p className="text-xs font-medium text-warn">Simpan sekarang — kode tidak ditampilkan lagi.</p><button type="button" className="btn btn-sm" onClick={() => setCode(null)}>Sudah disimpan</button></>}</form>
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
