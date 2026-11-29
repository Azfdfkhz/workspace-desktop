import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ipc, toErr, errMsg, type Me, type Settings } from '../lib/ipc';
import { ErrorBox, Field, Header, Info, PinInput, useBusy, Confirm } from '../ui';
import { pinError } from '../lib/pin';
import { ShortcutEditor } from './misc';

const Shell = ({ title, children }: { title: string; children: React.ReactNode }) => {
  const panel = useRef<HTMLElement>(null);
  const last = useRef(0);
  // Transparent window: the page background must not paint a rectangle around the card.
  useEffect(() => { document.documentElement.classList.add('auth-mode'); return () => document.documentElement.classList.remove('auth-mode'); }, []);
  // Fit the (fixed-width) auth window to the card: header + content's natural height + 2*20px transparent margin.
  // Runs after every render (errors/steps change the height); only calls Rust when it really changed.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const el = panel.current; const content = el?.querySelector<HTMLElement>('.auth-content'); const head = el?.querySelector<HTMLElement>('header');
      if (!el || !content) return;
      const h = Math.ceil((head?.offsetHeight ?? 54) + content.scrollHeight + 2 + 40);
      if (Math.abs(h - last.current) >= 2) { last.current = h; ipc.panelFit(h).catch(() => {}); }
    });
    return () => cancelAnimationFrame(raf);
  });
  return (
    <div className="auth-screen">
      <section className="auth-panel" ref={panel}>
        <Header title={title} right={<div className="flex items-center gap-1">
          <button className="window-control" aria-label="Minimize" title="Minimize" onClick={() => ipc.panelMinimize().catch(() => {})}>−</button>
          <button className="window-control window-control-close" aria-label="Tutup" title="Tutup" onClick={() => ipc.panelClose().catch(() => {})}>×</button>
        </div>} />
        <div className="auth-content scroll">{children}</div>
      </section>
    </div>
  );
};
const Logo = () => <div aria-hidden className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-white">W</div>;

/* ---------------- Setup wizard ---------------- */
type Step = 'welcome' | 'server' | 'password' | 'recovery' | 'shortcut';
export function Setup({ settings, onDone }: { settings: Settings; onDone: () => void }) {
  const [step, setStep] = useState<Step>('welcome');
  const [url, setUrl] = useState(settings.server_url ?? (import.meta.env.VITE_DEFAULT_SERVER_URL as string | undefined) ?? '');
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [code, setCode] = useState(''); const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const idx = ['welcome', 'server', 'password', 'recovery', 'shortcut'].indexOf(step);

  const checkServer = (e: FormEvent) => { e.preventDefault(); setErr(null); setOk(null);
    run(async () => { try { await ipc.checkServer(url.trim()); setOk('Server terhubung.'); setStep('password'); } catch (x) { setErr(errMsg(x)); } }); };
  const create = (e: FormEvent) => { e.preventDefault(); setErr(null);
    const pe = pinError(pw); if (pe) return setErr(pe);
    if (pw !== pw2) return setErr('Konfirmasi PIN tidak sama.');
    run(async () => { try { const r = await ipc.setupCreatePassword(url.trim(), pw); setCode(r.recovery_code); setPw(''); setPw2(''); setStep('recovery'); } catch (x) { setErr(errMsg(x)); } }); };

  return (
    <Shell title={`Setup Workspace · langkah ${idx + 1}/5`}>
      <Logo />
      {step === 'welcome' && (<>
        <h2 className="text-center text-lg font-semibold">Selamat datang di Workspace Desktop</h2>
        <p className="text-center text-muted">Akses cepat task dan notifikasi tim lewat floating bubble. Website tetap menjadi pusat pengelolaan.</p>
        <button className="btn btn-primary w-full" onClick={() => setStep('server')}>Mulai</button>
      </>)}
      {step === 'server' && (
        <form onSubmit={checkServer} className="space-y-3">
          <Field label="Alamat server Workspace (HTTPS)" id="url"><input id="url" className="input" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://workspace.contoh.id" inputMode="url" autoFocus /></Field>
          <ErrorBox msg={err} /><Info msg={ok} />
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Memeriksa…' : 'Periksa & lanjut'}</button>
        </form>
      )}
      {step === 'password' && (
        <form onSubmit={create} className="space-y-3">
          <p className="text-muted">PIN melindungi aplikasi di komputer ini. Tidak dikirim ke server.</p>
          <Field label="PIN (4–8 angka, disarankan 6)" id="pw"><PinInput id="pw" autoComplete="new-password" value={pw} onChange={setPw} autoFocus /></Field>
          <Field label="Konfirmasi PIN" id="pw2"><PinInput id="pw2" autoComplete="new-password" value={pw2} onChange={setPw2} /></Field>
          <ErrorBox msg={err} />
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Membuat…' : 'Buat PIN'}</button>
        </form>
      )}
      {step === 'recovery' && (<>
        <h2 className="font-semibold">Recovery Code</h2>
        <p className="text-muted">Simpan kode ini di tempat aman. Kode hanya ditampilkan sekali dan dipakai bila Anda lupa PIN.</p>
        <div className="card select-all break-all text-center font-mono text-base tracking-wider" aria-label="Recovery code">{code}</div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Saya sudah menyimpan kode ini</label>
        <button className="btn btn-primary w-full" disabled={!saved} onClick={() => { setCode(''); setStep('shortcut'); }}>Lanjut</button>
      </>)}
      {step === 'shortcut' && (<>
        <h2 className="font-semibold">Keyboard shortcut</h2>
        <ShortcutEditor initial={settings.shortcuts} compact />
        <button className="btn btn-primary w-full" onClick={onDone}>Lanjut ke login Workspace</button>
      </>)}
    </Shell>
  );
}

/* ---------------- Lock screen ---------------- */
export function Lock({ lockoutSeconds, onUnlocked }: { lockoutSeconds: number; onUnlocked: () => void }) {
  const [pw, setPw] = useState(''); const [err, setErr] = useState<string | null>(null);
  const [left, setLeft] = useState(lockoutSeconds);
  const [mode, setMode] = useState<'pw' | 'recover'>('pw');
  const [rc, setRc] = useState(''); const [np, setNp] = useState(''); const [np2, setNp2] = useState('');
  const [newCode, setNewCode] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetCred, setResetCred] = useState('');
  const { busy, run } = useBusy();

  useEffect(() => { setLeft(lockoutSeconds); }, [lockoutSeconds]);
  useEffect(() => {
    if (left <= 0) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [left > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const unlock = (e: FormEvent) => { e.preventDefault(); setErr(null);
    run(async () => { try { await ipc.unlock(pw); setPw(''); onUnlocked(); } catch (x) {
      const a = toErr(x); if (a.code === 'locked_out') setLeft(a.seconds ?? 30);
      setErr(a.code === 'bad_password' ? 'PIN salah.' : a.code === 'locked_out' ? 'Terlalu banyak percobaan.' : errMsg(x)); setPw(''); } }); };
  const recover = (e: FormEvent) => { e.preventDefault(); setErr(null);
    const pe = pinError(np); if (pe) return setErr(pe);
    if (np !== np2) return setErr('Konfirmasi PIN tidak sama.');
    run(async () => { try { const r = await ipc.recoverReset(rc.trim(), np); setNewCode(r.recovery_code); } catch (x) { setErr(errMsg(x)); } }); };

  if (newCode) return (
    <Shell title="PIN diganti"><Logo />
      <p className="text-muted">Recovery Code lama sudah tidak berlaku. Simpan kode baru ini:</p>
      <div className="card select-all break-all text-center font-mono text-base">{newCode}</div>
      <button className="btn btn-primary w-full" onClick={() => { setNewCode(null); onUnlocked(); }}>Saya sudah menyimpannya</button>
    </Shell>
  );
  return (
    <Shell title="Workspace terkunci"><Logo />
      {mode === 'pw' ? (
        <form onSubmit={unlock} className="space-y-3">
          <Field label="PIN" id="lpw"><PinInput id="lpw" free value={pw} onChange={setPw} autoFocus disabled={left > 0} autoComplete="current-password" /></Field>
          <ErrorBox msg={err} />
          {left > 0 && <p role="status" className="text-center text-warn">⏱ Coba lagi dalam {left} detik.</p>}
          <button className="btn btn-primary w-full" disabled={busy || left > 0 || !pw}>Buka kunci</button>
          <button type="button" className="w-full text-xs text-primary underline" onClick={() => { setMode('recover'); setErr(null); }}>Lupa PIN? Gunakan Recovery Code</button>
        </form>
      ) : (
        <form onSubmit={recover} className="space-y-3">
          <Field label="Recovery Code" id="rc"><input id="rc" className="input font-mono" value={rc} onChange={(e) => setRc(e.target.value)} autoFocus /></Field>
          <Field label="PIN baru (4–8 angka)" id="np"><PinInput id="np" value={np} onChange={setNp} autoComplete="new-password" /></Field>
          <Field label="Konfirmasi PIN baru" id="np2"><PinInput id="np2" value={np2} onChange={setNp2} autoComplete="new-password" /></Field>
          <ErrorBox msg={err} />
          <button className="btn btn-primary w-full" disabled={busy}>Atur ulang PIN</button>
          <button type="button" className="w-full text-xs text-muted underline" onClick={() => { setMode('pw'); setErr(null); }}>Kembali</button>
          {!confirmReset ? <button type="button" className="w-full text-xs text-bad underline" onClick={() => setConfirmReset(true)}>Reset aplikasi lokal</button>
            : <div className="space-y-2">
                <Field label="Masukkan PIN atau Recovery Code" id="rcred"><input id="rcred" type="password" className="input font-mono" value={resetCred} onChange={(e) => setResetCred(e.target.value)} /></Field>
                <Confirm text="Ini menghapus PIN, recovery code, dan pengaturan lokal. Data di server tidak terhapus; Anda tetap perlu login Workspace." yesLabel="Reset lokal"
                  onNo={() => { setConfirmReset(false); setResetCred(''); }} onYes={() => { run(async () => { try { await ipc.resetLocal(resetCred.trim() || undefined); setResetCred(''); onUnlocked(); } catch (x) { setErr(errMsg(x)); } }); }} />
              </div>}
        </form>
      )}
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
    <Shell title="Masuk ke Workspace"><Logo />
      <Info msg={notice} />
      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl border border-line p-1">
        {(['otp', 'password'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setErr(null); setInfo(null); }}
            className={`rounded-lg py-1 text-xs font-medium ${tab === t ? 'bg-primary text-white' : 'text-muted'}`}>{t === 'otp' ? 'Kode OTP' : 'Password'}</button>
        ))}
      </div>
      <ErrorBox msg={err} /><Info msg={info} />
      {tab === 'otp' ? (!sent ? (
        <form onSubmit={send} className="space-y-3">
          <Field label="Email" id="em"><input id="em" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim kode'}</button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-3">
          <Field label="Kode OTP 6 digit" id="otp"><input id="otp" inputMode="numeric" autoComplete="one-time-code" required className="input text-center font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} autoFocus /></Field>
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Memverifikasi…' : 'Verifikasi & masuk'}</button>
          <div className="flex justify-between text-xs"><button type="button" className="text-primary underline" onClick={() => send()} disabled={busy}>Kirim ulang</button>
            <button type="button" className="text-muted underline" onClick={() => { setSent(false); setCode(''); setInfo(null); }}>Ganti email</button></div>
        </form>
      )) : (
        <form onSubmit={login} className="space-y-3">
          <Field label="Email" id="em2"><input id="em2" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
          <Field label="Password" id="pw3"><input id="pw3" type="password" required className="input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></Field>
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Memproses…' : 'Masuk'}</button>
        </form>
      )}
      <p className="text-center text-[11px] text-muted">Login Google tersedia di website Workspace; desktop memakai OTP atau password.</p>
    </Shell>
  );
}
