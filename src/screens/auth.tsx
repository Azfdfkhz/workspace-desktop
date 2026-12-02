import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ipc, toErr, errMsg, type Me, type Profile, type Role, type Settings, type WorkspaceList } from '../lib/ipc';
import { ErrorBox, Field, Info, PinInput, useBusy, Confirm } from '../ui';
import { pinError } from '../lib/pin';
import { ShortcutEditor } from './misc';

/* ───────────────────────── shared landscape shell (design sheet "PIN & Pilih Workspace — Desktop") ───────────────────────── */
const BAR_H = 44;
const BODY_MIN = 396; // card min-height 440 - title bar: fits 1366x768

const LogoK = ({ size = 34 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 40 40">
    <defs><linearGradient id="au-lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5EC48C" /><stop offset="1" stopColor="#2F8F5B" /></linearGradient></defs>
    <rect x="3" y="5" width="8.5" height="30" rx="4.25" fill="url(#au-lg)" />
    <path d="M17.5 19.2 29.6 6.4" stroke="#3FA56F" strokeWidth="8.2" strokeLinecap="round" fill="none" />
    <path d="M17.8 21.6 29.4 34" stroke="#8A5A3B" strokeWidth="8.2" strokeLinecap="round" fill="none" />
  </svg>
);
const Svg = ({ d, size = 18, fill }: { d: ReactNode; size?: number; fill?: boolean }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
const ICON = {
  lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5h4" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5" /><path d="M12 16.2h.01" /></>,
  back: <path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6" />,
  enter: <path d="M20 5v6a2 2 0 0 1-2 2H5m0 0 4-4m-4 4 4 4" />,
};
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
const ROLE_TEXT: Record<Role, string> = { leader: 'Leader', management: 'Management', member: 'Member' };

/** Title bar (44px, draggable) + optional brand column + content. The window is sized to the card (fit_auth). */
function Shell({ title, side, children }: { title: string; side?: ReactNode | false; children: ReactNode }) {
  const card = useRef<HTMLElement>(null);
  const last = useRef(0);
  // Transparent window: the page background must not paint a rectangle around the card.
  useEffect(() => { document.documentElement.classList.add('auth-mode'); return () => document.documentElement.classList.remove('auth-mode'); }, []);
  // Fit the (fixed-width) auth window to the card: measure the content's NATURAL height (the stretch to the card's min-height is
  // switched off while measuring), then add title bar, borders and the 2*20px transparent margin. Only calls Rust on a real change.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const flow = card.current?.querySelector<HTMLElement>('.au-flow');
      if (!flow) return;
      const prev = flow.style.flex;
      flow.style.flex = 'none';
      const natural = flow.offsetHeight;
      flow.style.flex = prev;
      const h = Math.ceil(BAR_H + Math.max(BODY_MIN, natural) + 2 + 40);
      if (Math.abs(h - last.current) >= 2) { last.current = h; ipc.panelFit(h).catch(() => {}); }
    });
    return () => cancelAnimationFrame(raf);
  });
  return (
    <div className="au-screen">
      <section className="au-card" ref={card} aria-label={title}>
        <header className="au-bar" data-tauri-drag-region>
          <h1 data-tauri-drag-region>{title}</h1>
          <div className="au-bar-ctl">
            <button type="button" className="au-ctl" aria-label="Minimize" title="Minimize" onClick={() => ipc.panelMinimize().catch(() => {})}>−</button>
            <button type="button" className="au-ctl close" aria-label="Tutup" title="Tutup" onClick={() => ipc.panelClose().catch(() => {})}>×</button>
          </div>
        </header>
        <div className="au-body">
          {side !== false && (
            <aside className="au-side">
              <div className="au-brand"><LogoK /><strong>Workspace</strong></div>
              <div className="au-grow" />
              {side}
            </aside>
          )}
          <main className="au-main scroll"><div className="au-flow">{children}</div></main>
        </div>
      </section>
    </div>
  );
}

const Heading = ({ icon, title, sub, tone }: { icon?: ReactNode; title: string; sub?: string; tone?: 'ok' }) => (
  <div className="au-head">
    {icon && <span className={`au-ico${tone ? ` ${tone}` : ''}`}>{icon}</span>}
    <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
  </div>
);

function UserChips({ profile }: { profile: Profile | null }) {
  if (!profile) return null;
  return (
    <div className="au-chips">
      <div className="au-user"><span className="au-av">{initials(profile.display_name)}</span><div><b>{profile.display_name}</b><span>{profile.email}</span></div></div>
      <div className="au-ws"><span className="au-wsav">{initials(profile.workspace_name)}</span><span>{profile.workspace_name} · {ROLE_TEXT[profile.role] ?? profile.role}</span></div>
    </div>
  );
}

const Keys = ({ items }: { items: [string, string][] }) => (
  <div className="au-keys">{items.map(([k, t]) => <span key={k}><kbd>{k}</kbd> {t}</span>)}</div>
);
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/* ---------------- Setup wizard ---------------- */
type Step = 'welcome' | 'server' | 'password' | 'recovery' | 'shortcut';
export function Setup({ settings, onDone }: { settings: Settings; onDone: () => void }) {
  const [step, setStep] = useState<Step>('welcome');
  const [url, setUrl] = useState(settings.server_url ?? (import.meta.env.VITE_DEFAULT_SERVER_URL as string | undefined) ?? '');
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [code, setCode] = useState(''); const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const pw2Ref = useRef<HTMLInputElement>(null);
  const idx = ['welcome', 'server', 'password', 'recovery', 'shortcut'].indexOf(step);

  const checkServer = (e: FormEvent) => { e.preventDefault(); setErr(null); setOk(null);
    run(async () => { try { await ipc.checkServer(url.trim()); setOk('Server terhubung.'); setStep('password'); } catch (x) { setErr(errMsg(x)); } }); };
  const create = (e: FormEvent) => { e.preventDefault(); setErr(null);
    const pe = pinError(pw); if (pe) return setErr(pe);
    if (pw !== pw2) return setErr('Konfirmasi PIN tidak sama.');
    run(async () => { try { const r = await ipc.setupCreatePassword(url.trim(), pw); setCode(r.recovery_code); setPw(''); setPw2(''); setStep('recovery'); } catch (x) { setErr(errMsg(x)); } }); };

  return (
    <Shell title={`Setup Workspace · langkah ${idx + 1}/5`}>
      {step === 'welcome' && (<div className="au-stack">
        <h2 className="au-h2">Selamat datang di Workspace Desktop</h2>
        <p className="au-p">Akses cepat task dan notifikasi tim lewat floating bubble. Website tetap menjadi pusat pengelolaan.</p>
        <button className="btn btn-primary w-full" onClick={() => setStep('server')}>Mulai</button>
      </div>)}
      {step === 'server' && (
        <form onSubmit={checkServer} className="au-stack">
          <Field label="Alamat server Workspace (HTTPS)" id="url"><input id="url" className="input" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://workspace.contoh.id" inputMode="url" autoFocus /></Field>
          <ErrorBox msg={err} /><Info msg={ok} />
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Memeriksa…' : 'Periksa & lanjut'}</button>
        </form>
      )}
      {step === 'password' && (
        <form onSubmit={create} className="au-stack">
          <p className="au-p">PIN melindungi aplikasi di komputer ini. Tidak dikirim ke server.</p>
          <Field label="PIN (4–8 angka, disarankan 6)" id="pw"><PinInput id="pw" label="PIN baru" autoComplete="new-password" value={pw} onChange={setPw} autoFocus onEnter={() => pw2Ref.current?.focus()} /></Field>
          <Field label="Konfirmasi PIN" id="pw2"><PinInput id="pw2" label="Konfirmasi PIN" autoComplete="new-password" value={pw2} onChange={setPw2} inputRef={pw2Ref} /></Field>
          <ErrorBox msg={err} />
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Membuat…' : 'Buat PIN'}</button>
        </form>
      )}
      {step === 'recovery' && (<div className="au-stack">
        <h2 className="au-h2">Recovery Code</h2>
        <p className="au-p">Simpan kode ini di tempat aman. Kode hanya ditampilkan sekali dan dipakai bila Anda lupa PIN.</p>
        <div className="card select-all break-all text-center font-mono text-base tracking-wider" aria-label="Recovery code">{code}</div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Saya sudah menyimpan kode ini</label>
        <button className="btn btn-primary w-full" disabled={!saved} onClick={() => { setCode(''); setStep('shortcut'); }}>Lanjut</button>
      </div>)}
      {step === 'shortcut' && (<div className="au-stack">
        <h2 className="au-h2">Keyboard shortcut</h2>
        <ShortcutEditor initial={settings.shortcuts} compact />
        <button className="btn btn-primary w-full" onClick={onDone}>Lanjut ke login Workspace</button>
      </div>)}
    </Shell>
  );
}

/* ---------------- Lock screen ---------------- */
export function Lock({ lockoutSeconds, profile, onUnlocked }: { lockoutSeconds: number; profile: Profile | null; onUnlocked: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [left, setLeft] = useState(lockoutSeconds);
  const [mode, setMode] = useState<'pw' | 'recover'>('pw');
  const [rc, setRc] = useState(''); const [np, setNp] = useState(''); const [np2, setNp2] = useState('');
  const [newCode, setNewCode] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetCred, setResetCred] = useState('');
  const { busy, run } = useBusy();
  const pinRef = useRef<HTMLInputElement>(null);
  const np2Ref = useRef<HTMLInputElement>(null);
  const was = useRef(lockoutSeconds);

  useEffect(() => { setLeft(lockoutSeconds); }, [lockoutSeconds]);
  useEffect(() => {
    if (left <= 0) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [left > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  // Countdown finished: clear the lockout message and hand the keyboard back to the PIN boxes.
  useEffect(() => {
    if (left === 0 && was.current > 0) { setErr(null); setWrong(false); setTimeout(() => pinRef.current?.focus(), 0); }
    was.current = left;
  }, [left]);

  const unlock = (e: FormEvent) => { e.preventDefault();
    if (busy || left > 0 || !pw) return;
    if (/^\d+$/.test(pw) && pw.length < 4) { setWrong(true); setErr('PIN minimal 4 angka.'); return; }
    setErr(null);
    run(async () => { try { await ipc.unlock(pw); setPw(''); onUnlocked(); } catch (x) {
      const a = toErr(x);
      if (a.code === 'locked_out') { setLeft(a.seconds ?? 30); setErr(null); setWrong(false); }
      else { setWrong(true); setErr(a.code === 'bad_password' ? (typeof a.remaining === 'number' ? `PIN salah · sisa ${a.remaining} percobaan` : 'PIN salah') : errMsg(x)); }
      setPw(''); setTimeout(() => pinRef.current?.focus(), 0); } }); };
  const recover = (e: FormEvent) => { e.preventDefault(); setErr(null);
    const pe = pinError(np); if (pe) return setErr(pe);
    if (np !== np2) return setErr('Konfirmasi PIN tidak sama.');
    run(async () => { try { const r = await ipc.recoverReset(rc.trim(), np); setNewCode(r.recovery_code); } catch (x) { setErr(errMsg(x)); } }); };

  const side = <UserChips profile={profile} />;
  // Live region: errors immediately, the countdown only every 10 s (a per-second announcement would be noise).
  const live = err ?? (left > 0 && (left % 10 === 0 || left === lockoutSeconds) ? `Terlalu banyak percobaan. Coba lagi dalam ${left} detik.` : '');

  if (newCode) return (
    <Shell title="PIN diganti" side={side}>
      <div className="au-stack">
        <Heading icon={<Svg d={ICON.lock} />} title="PIN berhasil diganti" sub="Recovery Code lama sudah tidak berlaku. Simpan kode baru ini:" />
        <div className="card select-all break-all text-center font-mono text-base">{newCode}</div>
        <button className="btn btn-primary w-full" onClick={() => { setNewCode(null); onUnlocked(); }}>Saya sudah menyimpannya</button>
      </div>
    </Shell>
  );
  if (mode === 'recover') return (
    <Shell title="Atur ulang PIN" side={side}>
      <form onSubmit={recover} className="au-stack">
        <Heading icon={<Svg d={ICON.lock} />} title="Lupa PIN?" sub="Masukkan Recovery Code lalu buat PIN baru." />
        <Field label="Recovery Code" id="rc"><input id="rc" className="input font-mono" value={rc} onChange={(e) => setRc(e.target.value)} autoFocus /></Field>
        <Field label="PIN baru (4–8 angka)" id="np"><PinInput id="np" label="PIN baru" value={np} onChange={setNp} autoComplete="new-password" onEnter={() => np2Ref.current?.focus()} /></Field>
        <Field label="Konfirmasi PIN baru" id="np2"><PinInput id="np2" label="Konfirmasi PIN baru" value={np2} onChange={setNp2} autoComplete="new-password" inputRef={np2Ref} /></Field>
        <ErrorBox msg={err} />
        <button className="btn btn-primary w-full" disabled={busy}>Atur ulang PIN</button>
        <button type="button" className="au-link center" onClick={() => { setMode('pw'); setErr(null); }}>Kembali</button>
        {!confirmReset ? <button type="button" className="au-link center bad" onClick={() => setConfirmReset(true)}>Reset aplikasi lokal</button>
          : <div className="au-stack">
              <Field label="Masukkan PIN atau Recovery Code" id="rcred"><input id="rcred" type="password" className="input font-mono" value={resetCred} onChange={(e) => setResetCred(e.target.value)} /></Field>
              <Confirm text="Ini menghapus PIN, recovery code, dan pengaturan lokal. Data di server tidak terhapus; Anda tetap perlu login Workspace." yesLabel="Reset lokal"
                onNo={() => { setConfirmReset(false); setResetCred(''); }} onYes={() => { run(async () => { try { await ipc.resetLocal(resetCred.trim() || undefined); setResetCred(''); onUnlocked(); } catch (x) { setErr(errMsg(x)); } }); }} />
            </div>}
      </form>
    </Shell>
  );
  const locked = left > 0;
  return (
    <Shell title="Kunci Workspace" side={side}>
      <form onSubmit={unlock} className="au-lock" noValidate>
        <Heading icon={<Svg d={ICON.lock} />} title="Masukkan PIN" sub="Buka kunci Workspace" />
        <PinInput id="lpw" free label="PIN" value={pw} length={6} inputRef={pinRef}
          onChange={(v) => { setPw(v); if (wrong) { setWrong(false); setErr(null); } }}
          autoFocus disabled={locked || busy} error={wrong && !locked} autoComplete="current-password" />
        <div className="au-status" role="presentation">
          {locked ? <p className="warn"><Svg d={ICON.clock} size={16} /> <span>Terlalu banyak percobaan · coba lagi dalam <b>{mmss(left)}</b></span></p>
            : err ? <p className="bad"><Svg d={ICON.alert} size={16} /> <span>{err}</span></p>
            : <p>Ketik PIN dengan keyboard</p>}
        </div>
        <p className="au-sr" role="status" aria-live="polite">{live}</p>
        <div className="au-grow" />
        <div className="au-foot">
          <Keys items={[['Enter', 'buka'], ['⌫', 'hapus']]} />
          <button type="button" className="au-btn" onClick={() => { setMode('recover'); setErr(null); setWrong(false); setPw(''); }}>Lupa PIN?</button>
        </div>
        <button type="submit" className="au-sr" tabIndex={-1} disabled={busy || locked || !pw}>Buka kunci</button>
      </form>
    </Shell>
  );
}

/* ---------------- Workspace login ---------------- */
export function WorkspaceLogin({ onLoggedIn, notice }: { onLoggedIn: (m: Me) => void; notice: string | null }) {
  const [tab, setTab] = useState<'otp' | 'password'>('otp');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [code, setCode] = useState('');
  const [sent, setSent] = useState(false); const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  const { busy, run } = useBusy();

  const send = (e?: FormEvent) => { e?.preventDefault(); setErr(null); setInfo(null);
    run(async () => { try { await ipc.wsOtpSend(email.trim()); setSent(true); setInfo(`Kode 6 digit dikirim ke ${email.trim()}.`); } catch (x) { setErr(errMsg(x)); } }); };
  const verify = (e: FormEvent) => { e.preventDefault(); setErr(null);
    run(async () => { try { onLoggedIn(await ipc.wsOtpVerify(email.trim(), code.trim())); } catch (x) { setErr(errMsg(x)); } }); };
  const login = (e: FormEvent) => { e.preventDefault(); setErr(null);
    run(async () => { try { onLoggedIn(await ipc.wsLoginPassword(email.trim(), pw)); } catch (x) { setErr(errMsg(x)); } }); };

  return (
    <Shell title="Masuk ke Workspace">
      <div className="au-stack">
        <Info msg={notice} />
        <div role="tablist" className="au-tabs">
          {(['otp', 'password'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setErr(null); setInfo(null); }}
              className={tab === t ? 'on' : ''}>{t === 'otp' ? 'Kode OTP' : 'Password'}</button>
          ))}
        </div>
        <ErrorBox msg={err} /><Info msg={info} />
        {tab === 'otp' ? (!sent ? (
          <form onSubmit={send} className="au-stack">
            <Field label="Email" id="em"><input id="em" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim kode'}</button>
          </form>
        ) : (
          <form onSubmit={verify} className="au-stack">
            <Field label="Kode OTP 6 digit" id="otp"><input id="otp" inputMode="numeric" autoComplete="one-time-code" required className="input text-center font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></Field>
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Memverifikasi…' : 'Verifikasi & masuk'}</button>
            <div className="flex justify-between text-xs"><button type="button" className="au-link" onClick={() => send()} disabled={busy}>Kirim ulang</button>
              <button type="button" className="au-link muted" onClick={() => { setSent(false); setCode(''); setInfo(null); }}>Ganti email</button></div>
          </form>
        )) : (
          <form onSubmit={login} className="au-stack">
            <Field label="Email" id="em2"><input id="em2" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
            <Field label="Password" id="pw3"><input id="pw3" type="password" required className="input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></Field>
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Memproses…' : 'Masuk'}</button>
          </form>
        )}
        <p className="au-note">Login Google tersedia di website Workspace; desktop memakai OTP atau password.</p>
      </div>
    </Shell>
  );
}

/* ---------------- Workspace picker (shown right after login when the account has > 1 workspace) ---------------- */
export function WorkspacePicker({ me, list, onDone, onSwitchAccount }: { me: Me; list: WorkspaceList; onDone: (m: Me) => void; onSwitchAccount: () => void }) {
  const items = list.items;
  const currentId = list.current_id ?? me.workspace.id;
  const [sel, setSel] = useState(Math.max(0, items.findIndex((w) => w.id === currentId)));
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const ws = items[sel]!;
  const stat = useMemo(() => {
    const s = ws.stats ?? (ws.id === me.workspace.id ? { open: me.stats.open, revision: me.stats.revision, unread: me.stats.unread } : undefined);
    return [['Tugas aktif', s?.open], ['Perlu revisi', s?.revision], ['Notifikasi', s?.unread]] as [string, number | undefined][];
  }, [ws, me]);

  const proceed = () => run(async () => {
    setErr(null);
    try {
      if (ws.id !== currentId) await ipc.selectWorkspace(ws.id);
      onDone(ws.id !== currentId ? await ipc.refreshMe() : me);
    } catch (x) { setErr(errMsg(x)); }
  });
  const go = useRef(proceed); go.current = proceed;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(items.length - 1, i + 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
      else if (/^[1-9]$/.test(e.key) && Number(e.key) <= items.length) setSel(Number(e.key) - 1);
      else if (e.key === 'Enter') { if (e.target instanceof HTMLButtonElement && !e.target.dataset.go) return; e.preventDefault(); void go.current(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [items.length]);

  return (
    <Shell title="Pilih Workspace" side={false}>
      <div className="au-split">
        <section className="au-pick">
          <h2 className="au-h2">Pilih workspace</h2>
          <p className="au-p sm">Masuk sebagai {me.user.email}</p>
          <div className="au-list" role="listbox" aria-label="Daftar workspace" aria-activedescendant={`aw-${sel}`}>
            {items.map((w, i) => (
              <div key={w.id} id={`aw-${i}`} role="option" aria-selected={i === sel} className={`au-wsrow${i === sel ? ' on' : ''}`} onClick={() => setSel(i)}>
                <span className="au-sq">{initials(w.name)}</span>
                <div><b>{w.name}</b><span>{ROLE_TEXT[w.role] ?? w.role} · {w.member_count} anggota</span></div>
                <i className="au-idx">{i + 1}</i>
              </div>
            ))}
          </div>
          <div className="au-grow" />
          <Keys items={[['↑', ''], ['↓', 'pilih'], ['Enter', 'lanjut']]} />
        </section>
        <section className="au-detail">
          <div className="au-dhead">
            <span className="au-sq lg">{initials(ws.name)}</span>
            <div><h2>{ws.name}</h2><span className="au-role"><i />{ROLE_TEXT[ws.role] ?? ws.role}</span></div>
          </div>
          <div className="au-stats">{stat.map(([l, n]) => <div key={l}><b>{n ?? '—'}</b><span>{l}</span></div>)}</div>
          <div className="au-grow" />
          <ErrorBox msg={err} />
          <button type="button" data-go="1" className="au-cta" disabled={busy} onClick={() => void proceed()}>{busy ? 'Memproses…' : 'Lanjutkan'} <Svg d={ICON.enter} size={16} /></button>
          <p className="au-note">Sesi tetap aktif — tidak perlu login ulang · <button type="button" className="au-link" onClick={onSwitchAccount}>Ganti akun</button></p>
        </section>
      </div>
    </Shell>
  );
}
