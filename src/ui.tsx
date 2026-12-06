import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Priority, Status } from './lib/ipc';
import { errMsg } from './lib/ipc';
import { PIN_MAX, digitsOnly } from './lib/pin';
import Icon from './components/Icon';

// Status vocabulary + colors = team-workspace/src/components/ui.tsx (STATUS), so a task reads the same in both apps.
export const STATUS: Record<Status, { label: string; cls: string; dot: string }> = {
  not_started: { label: 'Belum mulai', cls: 'bg-sunken text-muted', dot: 'bg-muted' },
  todo: { label: 'To do', cls: 'bg-sunken text-ink', dot: 'bg-muted' },
  in_progress: { label: 'Dikerjakan', cls: 'bg-primary-soft text-primary-dark', dot: 'bg-primary' },
  in_review: { label: 'Direview', cls: 'badge-line', dot: 'bg-ink' },
  revision: { label: 'Revisi', cls: 'bg-warn-soft text-warn', dot: 'bg-warn' },
  completed: { label: 'Selesai', cls: 'bg-ok-soft text-ok', dot: 'bg-ok' },
  cancelled: { label: 'Dibatalkan', cls: 'bg-sunken text-muted', dot: 'bg-line-strong' },
};
export const STATUS_LABEL = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label])) as Record<Status, string>;
export const PRIORITY_LABEL: Record<Priority, string> = { low: 'Rendah', medium: 'Sedang', high: 'Tinggi', urgent: 'Mendesak' };
export const PRIORITY_CLS: Record<Priority, string> = { low: 'text-muted', medium: 'text-primary', high: 'text-warn', urgent: 'text-bad font-semibold' };
/** Ring color at the left of a task row (website TugasRow RING). */
export const RING: Record<Status, string> = {
  revision: 'border-bad', in_progress: 'border-info', in_review: 'border-warn', completed: 'border-ok', todo: 'border-faint', not_started: 'border-faint', cancelled: 'border-line-strong',
};

export const StatusBadge = ({ s }: { s: Status }) => {
  const st = STATUS[s];
  return (
    <span className={`badge ${st?.cls ?? 'bg-neutral-soft text-muted'}`}>
      <span aria-hidden className={`inline-block h-1 w-1 rounded-full ${st?.dot ?? 'bg-muted'}`} />{st?.label ?? s}
    </span>
  );
};
export const PriorityBadge = ({ p }: { p: Priority }) => (
  <span className={`text-xs ${PRIORITY_CLS[p]}`}>{p === 'urgent' ? '!! ' : p === 'high' ? '! ' : ''}{PRIORITY_LABEL[p]}</span>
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

export const Spinner = ({ label = 'Memuat…' }: { label?: string }) => <p role="status" className="p-6 text-center text-sm text-muted">{label}</p>;
/** Placeholder rows that reserve roughly the final height, so content arriving doesn't push the layout around. */
export const Skeleton = ({ rows = 3 }: { rows?: number }) => (
  <ul role="status" aria-label="Memuat…" className="skeleton-list">
    {Array.from({ length: rows }, (_, i) => <li key={i}><i className="sk sk-1" /><i className="sk sk-2" /></li>)}
  </ul>
);
export const ErrorBox = ({ msg, onRetry }: { msg: string | null; onRetry?: () => void }) =>
  msg ? (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-bad-line bg-bad-soft p-3 text-sm text-bad">
      <span aria-hidden className="mt-0.5 shrink-0">⚠</span>
      <span>{msg} {onRetry && <button type="button" className="ml-1 font-medium underline" onClick={onRetry}>Coba lagi</button>}</span>
    </div>
  ) : null;
export const Info = ({ msg }: { msg: string | null }) =>
  msg ? <div role="status" className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary-soft p-3 text-sm text-primary-dark"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" /><span>{msg}</span></div> : null;
/** Dashed empty card, as on the website. */
export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-line bg-sunken py-12 text-center"><p className="text-sm text-muted">{children}</p></div>
);

export function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return <div><label className="label" htmlFor={id}>{label}</label>{children}</div>;
}

export function Confirm({ text, onYes, onNo, yesLabel = 'Lanjutkan' }: { text: string; onYes: () => void; onNo: () => void; yesLabel?: string }) {
  return (
    <div role="alertdialog" aria-label="Konfirmasi" className="space-y-3 rounded-2xl border border-warn bg-warn-soft p-4">
      <p className="text-sm text-ink">{text}</p>
      <div className="flex gap-2"><button type="button" className="btn btn-primary btn-sm" onClick={onYes}>{yesLabel}</button><button type="button" className="btn btn-sm" onClick={onNo}>Batal</button></div>
    </div>
  );
}

/** Last result per cache key, kept across screen changes: coming back to a screen shows the previous data at once
 *  (and refreshes silently) instead of a blank/skeleton flash on every navigation. Cleared when the session ends. */
const asyncCache = new Map<string, unknown>();
export const clearAsyncCache = () => asyncCache.clear();

/** Simple async loader. Re-runs when `deps` change; exposes reload. No polling.
 *  Stale-while-revalidate: `loading` is true ONLY until the first result arrives (never when `cacheKey` has a cached value).
 *  A later reload() keeps the old data on screen and flips `refreshing` instead. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], cacheKey?: string) {
  const cached = cacheKey ? (asyncCache.get(cacheKey) as T | undefined) : undefined;
  const [data, setData] = useState<T | null>(cached ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(cached === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  const seq = useRef(0);
  const has = useRef(cached !== undefined);
  const fnRef = useRef(fn); fnRef.current = fn;
  const keyRef = useRef(cacheKey); keyRef.current = cacheKey;
  const reload = useCallback(() => {
    const my = ++seq.current; // a slower, older response must never overwrite a newer one
    if (has.current) setRefreshing(true); else setLoading(true);
    setError(null);
    fnRef.current().then((d) => { if (alive.current && my === seq.current) { has.current = true; if (keyRef.current) asyncCache.set(keyRef.current, d); setData(d); } })
      .catch((e) => { if (alive.current && my === seq.current) setError(errMsg(e)); })
      .finally(() => { if (alive.current && my === seq.current) { setLoading(false); setRefreshing(false); } });
  }, []);
  useEffect(() => { alive.current = true; reload(); return () => { alive.current = false; }; }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, refreshing, reload, setData };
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

/** Screen header (Calm sheets): optional "‹ Tugas" back link, 26px title, muted sub, actions right. Also a window drag region. */
export function Header({ title, sub, onBack, backLabel = 'Kembali', right }: { title: string; sub?: ReactNode; onBack?: () => void; backLabel?: string; right?: ReactNode }) {
  return (
    <header data-tauri-drag-region className="mb-5 flex flex-none flex-wrap items-end justify-between gap-4">
      <div data-tauri-drag-region className="min-w-0">
        {onBack && <button type="button" className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink" onClick={onBack}><Icon name="left" className="h-4 w-4" />{backLabel}</button>}
        <h1 data-tauri-drag-region className="truncate text-[26px] font-semibold leading-tight tracking-tight text-ink">{title}</h1>
        {sub && <div className="mt-1 text-sm leading-6 text-muted">{sub}</div>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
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
