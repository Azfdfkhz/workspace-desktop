import { useCallback } from 'react';
import { errMsg, ipc, type View } from '../lib/ipc';
import { timeApi, useTimeState } from '../lib/time';
import { byStart, clockSecs, fmtClock, fmtDurShort, sessionSecs, totals, type TimeSession } from '../lib/timefmt';
import { ErrorBox, Header, Spinner, useBusy } from '../ui';
import Icon from '../components/Icon';

// Overview — design sheet "Overview — Desktop".
// Data = the documented `GET timer` + `GET timer/sessions` only (today, WIB). The sheet's "Aktivitas terakhir" and
// the weekly/monthly views need a history range that is not documented (BLOCKED_API_REQUIREMENTS §8), so the list
// here is today's finished sessions and "Lihat semua" opens Focus Workspace, which shows the same day.
type Go = (view: View, id?: string) => void;

export function OverviewScreen({ go }: { go: Go }) {
  const { state, error, reload, apply, setError, nowMs } = useTimeState();
  const { busy, run } = useBusy();
  const pause = useCallback(() => run(async () => {
    try { apply(await timeApi.pause()); ipc.timeNotify().catch(() => {}); setError(null); } catch (e) { setError(errMsg(e)); }
  }), [apply, run, setError]);

  if (!state) return error ? (
    <div className="flex h-full flex-col"><Header title="Overview" sub="Ringkasan aktivitas hari ini" /><ErrorBox msg={error} onRetry={reload} /></div>
  ) : <Spinner />;

  const running = state.running;
  const onBreak = running?.kind === 'break';
  const sum = totals(state.sessions, nowMs);
  const focusSessions = state.sessions.filter((s) => s.kind === 'focus' && sessionSecs(s, nowMs) > 0).length;
  const finished: TimeSession[] = byStart(state.sessions).filter((s) => s.ended_at).reverse().slice(0, 3);
  const secs = running ? clockSecs(state, running, nowMs) : 0;
  const ref = state.reference && state.reference.samples > 0 ? state.reference : null;
  const refPct = ref && running && !onBreak ? Math.min(100, (secs / Math.max(1, ref.avg_seconds)) * 100) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto pr-1">
      <Header title="Overview" sub="Ringkasan aktivitas hari ini" />
      <ErrorBox msg={error} />
      <section className="card flex flex-wrap items-center justify-between gap-4" aria-label="Aktivitas sekarang">
        <div className="min-w-0">
          <span className={`badge ${running ? (onBreak ? 'bg-warn-soft text-warn' : 'bg-primary-soft text-primary-dark') : 'bg-neutral-soft text-muted'}`}>
            <i className={`inline-block h-1.5 w-1.5 rounded-full ${running ? (onBreak ? 'bg-warn' : 'bg-primary') : 'bg-muted'}`} />
            {running ? (onBreak ? 'Istirahat' : 'Sedang bekerja') : 'Belum ada sesi berjalan'}
          </span>
          <h2 className="mt-3 truncate text-xl font-semibold text-ink" title={running?.title}>{running ? (onBreak ? 'Istirahat' : running.title) : 'Mulai dari Focus Workspace'}</h2>
          {running && !onBreak && running.subtitle && <p className="mt-1 truncate text-sm text-muted">{running.subtitle}</p>}
        </div>
        <div className="flex flex-col items-end gap-3">
          {running && <p className="text-4xl font-semibold tabular-nums tracking-tight text-ink" role="timer">{fmtClock(secs)}</p>}
          <div className="flex gap-2">
            {running && !onBreak && <button className="btn" disabled={busy} onClick={pause}><span aria-hidden className="font-bold">❚❚</span>Jeda</button>}
            <button className="btn btn-primary" onClick={() => go('focus')}><Icon name="arrow" className="h-4 w-4" />Buka Focus Workspace</button>
          </div>
        </div>
      </section>

      <dl className="mt-4 grid grid-cols-3 divide-x divide-line">
        <div className="px-5 first:pl-1"><dt className="text-xs text-muted">Total fokus hari ini</dt><dd className="mt-1 text-xl font-semibold text-ink">{fmtDurShort(sum.focus)}</dd></div>
        <div className="px-5"><dt className="text-xs text-muted">Total istirahat</dt><dd className="mt-1 text-xl font-semibold text-ink">{sum.rest > 0 ? fmtDurShort(sum.rest) : '—'}</dd></div>
        <div className="px-5"><dt className="text-xs text-muted">Sesi hari ini</dt><dd className="mt-1 text-xl font-semibold text-ink">{focusSessions} sesi</dd></div>
      </dl>

      <div className="mt-4 grid gap-4 pb-2 min-[901px]:grid-cols-[minmax(0,1fr)_300px]">
        <section className="card" aria-label="Aktivitas terakhir">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">Aktivitas terakhir</h2>
            <button className="text-sm font-medium text-primary-dark hover:underline" onClick={() => go('focus')}>Lihat semua</button>
          </div>
          {!state.history && <p className="mt-3 rounded-2xl bg-sunken p-3 text-xs text-muted">Riwayat hari ini belum tersedia: route <code>timer/sessions</code> belum aktif di website.</p>}
          <ul className="mt-3 divide-y divide-line">
            {finished.length === 0 && <li className="py-6 text-center text-sm text-muted">Belum ada sesi selesai hari ini.</li>}
            {finished.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{s.kind === 'break' ? 'Istirahat' : s.title}</p>
                  {s.kind === 'focus' && s.subtitle && <p className="truncate text-xs text-muted">{s.subtitle}</p>}</div>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="badge bg-primary-soft text-primary-dark"><i className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />Sesi selesai</span>
                  <span className="w-14 text-right text-sm font-semibold tabular-nums text-ink">{fmtDurShort(sessionSecs(s, nowMs))}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <aside className="rounded-3xl bg-sunken p-5" aria-label="Referensi pekerjaan">
          <h2 className="text-base font-semibold text-ink">Referensi pekerjaan</h2>
          {ref ? (<>
            <p className="mt-3 text-sm text-muted">Rata-rata {fmtDurShort(ref.avg_seconds)} dari {ref.samples} data pembanding</p>
            {running && !onBreak && (<>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface" role="img" aria-label="Sesi ini dibanding rata-rata"><i className="block h-full rounded-full bg-primary/60" style={{ width: `${refPct}%` }} /></div>
              <p className="mt-2 text-sm text-muted">Sesi ini {fmtDurShort(secs)}</p>
            </>)}
          </>) : <p className="mt-3 text-sm text-muted">Belum ada data pembanding yang cukup.</p>}
          <p className="mt-4 text-xs text-muted">Hanya referensi dari riwayatmu sendiri — bukan target.</p>
        </aside>
      </div>
    </div>
  );
}
