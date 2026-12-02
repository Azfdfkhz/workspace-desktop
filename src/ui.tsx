import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Priority, Status } from './lib/ipc';
import { errMsg } from './lib/ipc';
import { PIN_MAX, digitsOnly } from './lib/pin';

export const STATUS_LABEL: Record<Status, string> = {
  pending_approval: 'Menunggu Persetujuan', not_started: 'Belum dimulai', todo: 'Ditugaskan', in_progress: 'Sedang Dikerjakan', in_review: 'Menunggu Review', revision: 'Perlu Revisi', completed: 'Selesai', cancelled: 'Dibatalkan',
};
export const STATUS_ICON: Record<Status, string> = { pending_approval: '⏳', not_started: '○', todo: '○', in_progress: '◐', in_review: '◔', revision: '↻', completed: '✓', cancelled: '✕' };
export const PRIORITY_LABEL: Record<Priority, string> = { low: 'Rendah', medium: 'Sedang', high: 'Tinggi', urgent: 'Mendesak' };

export const StatusBadge = ({ s }: { s: Status }) => (
  <span className={`badge ${s === 'revision' ? 'text-warn border-warn/40' : s === 'completed' ? 'text-ok border-ok/40' : ''}`}>
    <span aria-hidden>{STATUS_ICON[s]}</span>{STATUS_LABEL[s]}
  </span>
);
export const PriorityBadge = ({ p }: { p: Priority }) => (
  <span className={`badge ${p === 'urgent' ? 'text-bad border-bad/40' : p === 'high' ? 'text-warn border-warn/40' : 'text-muted'}`}>
    {p === 'urgent' ? '!! ' : p === 'high' ? '! ' : ''}{PRIORITY_LABEL[p]}
  </span>
);

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function fmtSize(n: number | null | undefined): string {
  if (!n) return '';
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export const Spinner = ({ label = 'Memuat…' }: { label?: string }) => <p role="status" className="p-4 text-center text-muted">{label}</p>;
export const ErrorBox = ({ msg, onRetry }: { msg: string | null; onRetry?: () => void }) =>
  msg ? (
    <div role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-2 text-xs text-bad">
      ⚠ {msg} {onRetry && <button className="ml-1 underline" onClick={onRetry}>Coba lagi</button>}
    </div>
  ) : null;
export const Info = ({ msg }: { msg: string | null }) => (msg ? <div role="status" className="rounded-xl border border-ok/40 bg-ok/10 p-2 text-xs text-ok">✓ {msg}</div> : null);
export const Empty = ({ children }: { children: ReactNode }) => <p className="p-4 text-center text-muted">{children}</p>;

export function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return <div><label className="label" htmlFor={id}>{label}</label>{children}</div>;
}

export function Confirm({ text, onYes, onNo, yesLabel = 'Lanjutkan' }: { text: string; onYes: () => void; onNo: () => void; yesLabel?: string }) {
  return (
    <div role="alertdialog" aria-label="Konfirmasi" className="card space-y-2 border-warn/50">
      <p>{text}</p>
      <div className="flex gap-2"><button className="btn btn-primary btn-sm" onClick={onYes}>{yesLabel}</button><button className="btn btn-sm" onClick={onNo}>Batal</button></div>
    </div>
  );
}

/** Simple async loader. Re-runs when `deps` change; exposes reload. No polling. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  const fnRef = useRef(fn); fnRef.current = fn;
  const reload = useCallback(() => {
    setLoading(true); setError(null);
    fnRef.current().then((d) => { if (alive.current) setData(d); }).catch((e) => { if (alive.current) setError(errMsg(e)); })
      .finally(() => { if (alive.current) setLoading(false); });
  }, []);
  useEffect(() => { alive.current = true; reload(); return () => { alive.current = false; }; }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, reload, setData };
}

/** Guards against double submits (duplicate tasks / submissions). */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (lock.current) return undefined;
    lock.current = true; setBusy(true);
    try { return await fn(); } finally { lock.current = false; setBusy(false); }
  }, []);
  return { busy, run };
}

export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <header data-tauri-drag-region className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
      {onBack && <button className="btn btn-sm" onClick={onBack} aria-label="Kembali">←</button>}
      <h1 data-tauri-drag-region className="flex-1 truncate text-sm font-semibold">{title}</h1>
      {right}
    </header>
  );
}

/** Numeric PIN field: 6 boxes (8 when the user types more) driven by ONE hidden input, keyboard only.
 *  `free` (unlock / "current PIN" only): a non-digit key or paste switches to a plain password field so a legacy
 *  (non-numeric) password can still be typed. Visual spec: design sheet "PIN & Pilih Workspace — Desktop". */
export function PinInput({ id, value, onChange, autoComplete = 'off', autoFocus, disabled, free, length = 6, error, label = 'PIN', inputRef, onEnter }: {
  id: string; value: string; onChange: (v: string) => void; autoComplete?: string; autoFocus?: boolean; disabled?: boolean; free?: boolean;
  length?: number; error?: boolean; label?: string; inputRef?: React.RefObject<HTMLInputElement>; onEnter?: () => void;
}) {
  const [focus, setFocus] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } };
  if (legacy) {
    return (
      <div className="au-legacy">
        <input id={id} type="password" className="input" autoFocus aria-label={`${label} (password lama)`} autoComplete={autoComplete} disabled={disabled}
          value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={key} />
        <button type="button" className="au-link" onClick={() => { setLegacy(false); onChange(''); }}>Kembali ke PIN angka</button>
      </div>
    );
  }
  const n = value.length > length ? PIN_MAX : length;
  const active = focus && !disabled && value.length < n ? value.length : -1;
  return (
    <div className={`au-pin${error ? ' err' : ''}${disabled ? ' off' : ''}`} style={{ ['--n' as string]: n }} onMouseDown={(e) => { e.preventDefault(); ref.current?.focus(); }}>
      <div className="au-boxes" aria-hidden="true">
        {Array.from({ length: n }, (_, i) => (
          <span key={i} className={`au-box${i < value.length ? ' fill' : ''}${i === active ? ' on' : ''}`}>
            {i < value.length ? <i className="au-dot" /> : i === active ? <i className="au-caret" /> : null}
          </span>
        ))}
      </div>
      <input id={id} ref={ref} type="password" inputMode="numeric" className="au-pin-input" aria-label={label} aria-invalid={error || undefined}
        autoComplete={autoComplete} autoFocus={autoFocus} disabled={disabled} maxLength={free ? undefined : PIN_MAX} value={value}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onKeyDown={key}
        onChange={(e) => {
          const v = e.target.value;
          if (free && /\D/.test(v)) { setLegacy(true); onChange(v); return; }
          onChange(digitsOnly(v));
        }} />
    </div>
  );
}
