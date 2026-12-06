import { useCallback, useEffect, useState } from 'react';
import { errMsg, ipc, on, type TaskSummary } from '../lib/ipc';
import { timeApi, useTimeState } from '../lib/time';
import { autoClosed, autoText, barSegments, byStart, clockSecs, fmtClock, fmtDurLong, fmtDurShort, hm, lastFocus, sessionSecs, totals, type TimeSession, type TimeState } from '../lib/timefmt';
import { ErrorBox, Header, Spinner, useAsync, useBusy } from '../ui';
import Icon from '../components/Icon';

// Focus Workspace — design sheet "Focus Workspace — Desktop" (+ "Istirahat" variant).
// Rules (server, migration 0013): heartbeat is sent by Rust; here we only show state and offer
// "Jeda sejak jam …" when the user comes back after >= 5 min of inactivity.

const STARTABLE = 'not_started,todo,in_progress,revision';

function IdlePrompt({ sinceSec, onPauseAt, onKeep, busy }: { sinceSec: number; onPauseAt: () => void; onKeep: () => void; busy: boolean }) {
  const t = hm(sinceSec * 1000);
  return (
    <div role="alertdialog" aria-label="Masih mengerjakan?" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn bg-warn-soft px-4 py-3 text-sm text-ink">
      <span>Tidak ada aktivitas sejak <b>{t}</b>. Masih mengerjakan?</span>
      <span className="flex gap-2">
        <button className="btn btn-sm" disabled={busy} onClick={onPauseAt}>Jeda sejak {t}</button>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={onKeep}>Masih dikerjakan</button>
      </span>
    </div>
  );
}

function StartForm({ initial, onStart, busy }: { initial?: TimeSession | null; onStart: (taskId: string) => void; busy: boolean }) {
  const [taskId, setTaskId] = useState('');
  // The server only times tasks you are PIC of and that are being worked on (time_start).
  const tasks = useAsync(() => ipc.api<{ items: TaskSummary[] }>('GET', `/api/desktop/tasks?scope=mine&status=${STARTABLE}&limit=50`), []);
  const items = tasks.data?.items ?? [];
  return (
    <div className="mx-auto w-full max-w-sm space-y-3 text-left">
      {initial?.task_id && (
        <button className="btn btn-primary w-full" disabled={busy} onClick={() => onStart(initial.task_id!)}>
          <Icon name="refresh" className="h-4 w-4" />Lanjutkan: <span className="truncate">{initial.title}</span>
        </button>
      )}
      {tasks.loading ? <Spinner /> : items.length === 0 ? (
        <p className="rounded-2xl bg-sunken p-3 text-center text-sm text-muted">{tasks.error ?? 'Tidak ada tugas yang bisa dikerjakan. Timer hanya untuk tugas yang kamu PIC-i.'}</p>
      ) : (<>
        <div><label className="label" htmlFor="tf-task">Pilih tugas</label>
          <select id="tf-task" className="input" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
            <option value="">Pilih tugas…</option>
            {items.map((t) => <option key={t.id} value={t.id}>{t.title}{t.project ? ` — ${t.project.name}` : ''}</option>)}
          </select></div>
        <button className={`btn w-full ${initial?.task_id ? '' : 'btn-primary'}`} disabled={busy || !taskId} onClick={() => onStart(taskId)}>Mulai fokus</button>
        <p className="text-center text-xs text-muted">Status tugas otomatis menjadi “Dikerjakan”.</p>
      </>)}
    </div>
  );
}

function TodayPanel({ state, nowMs }: { state: TimeState; nowMs: number }) {
  const list = byStart(state.sessions);
  const seg = barSegments(list, nowMs);
  return (
    <aside className="card flex min-h-0 flex-col" aria-label="Sesi hari ini">
      <h2 className="text-base font-semibold text-ink">Sesi hari ini</h2>
      <div className="mt-3 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-sunken" role="img" aria-label="Proporsi fokus dan istirahat hari ini">
        {seg.map((s) => <i key={s.id} style={{ width: `${s.pct}%` }} className={s.kind === 'break' ? 'bg-warn-soft' : 'bg-primary/60'} />)}
      </div>
      <div className="mt-3 flex gap-2 text-xs">
        <span className="badge bg-primary-soft text-primary-dark"><i className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />Fokus</span>
        <span className="badge bg-warn-soft text-warn"><i className="inline-block h-1.5 w-1.5 rounded-full bg-warn" />Istirahat</span>
      </div>
      <ul className="mt-4 min-h-0 flex-1 divide-y divide-line overflow-y-auto">
        {list.length === 0 && <li className="py-6 text-center text-sm text-muted">Belum ada sesi hari ini.</li>}
        {list.map((s) => {
          const live = !s.ended_at;
          return (
            <li key={s.id} className="py-3">
              <p className="text-xs text-muted">{hm(s.started_at)} – {live ? 'sekarang' : hm(s.ended_at!)}</p>
              <p className="mt-0.5 truncate text-sm font-semibold text-ink" title={s.title}>
                {s.kind === 'break' ? 'Istirahat' : 'Fokus'} · {fmtDurShort(sessionSecs(s, nowMs))}
              </p>
              {s.kind === 'focus' && <p className="truncate text-xs text-muted">{s.title}</p>}
            </li>
          );
        })}
      </ul>
      {!state.history && <p className="mt-3 rounded-2xl bg-sunken p-3 text-xs text-muted">Riwayat hari ini muncul setelah route <code>timer/sessions</code> dipasang di website (lihat CHANGES-desktop-timer-drive.md).</p>}
      {state.reference && state.reference.samples > 0 && (
        <div className="mt-3 rounded-2xl bg-sunken p-3 text-xs text-muted">
          <p className="mb-1 font-medium text-ink">Referensi</p>
          Pekerjaan sejenis rata-rata {fmtDurShort(state.reference.avg_seconds)} ({state.reference.samples} data).
        </div>
      )}
    </aside>
  );
}

function SwitchPicker({ current, value, onChange }: { current: string | null; value: string; onChange: (v: string) => void }) {
  const tasks = useAsync(() => ipc.api<{ items: TaskSummary[] }>('GET', `/api/desktop/tasks?scope=mine&status=${STARTABLE}&limit=50`), []);
  return (
    <select className="input" aria-label="Tugas berikutnya" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pilih tugas berikutnya…</option>
      {(tasks.data?.items ?? []).filter((t) => t.id !== current).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
    </select>
  );
}

export default function FocusWorkspace() {
  const { state, error, apply, setError, nowMs } = useTimeState();
  const { busy, run } = useBusy();
  const [switching, setSwitching] = useState(false);
  const [switchTask, setSwitchTask] = useState('');
  const [idleSince, setIdleSince] = useState<number | null>(null);

  const checkIdle = useCallback(() => { ipc.timeIdlePending().then((v) => setIdleSince(v ?? null)).catch(() => {}); }, []);
  useEffect(() => {
    checkIdle();
    const un = [on('time-idle-return', checkIdle)];
    return () => { un.forEach((p) => p.then((f) => f()).catch(() => {})); };
  }, [checkIdle]);

  const act = useCallback((fn: () => Promise<TimeState>) => run(async () => {
    try { apply(await fn()); ipc.timeNotify().catch(() => {}); setError(null); setSwitching(false); setSwitchTask(''); } catch (e) { setError(errMsg(e)); }
  }), [apply, run, setError]);
  const clearIdle = () => { setIdleSince(null); ipc.timeIdleClear().catch(() => {}); };

  if (!state) return error ? <div className="p-1"><ErrorBox msg={error} /></div> : <Spinner />;

  const running = state.running;
  const onBreak = running?.kind === 'break';
  const list = state.sessions;
  const sum = totals(list, nowMs);
  const secs = running ? clockSecs(state, running, nowMs) : 0;
  const resumeFrom = lastFocus(list);
  const closed = autoClosed(list, !!running);
  const start = (taskId: string) => act(() => timeApi.start(taskId));

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto pr-1">
      <Header title="Focus Workspace" sub="Timer, aktivitas, dan istirahat" />
      <ErrorBox msg={error} />
      {running && idleSince !== null && (
        <IdlePrompt sinceSec={idleSince} busy={busy}
          onKeep={() => { void act(async () => { await timeApi.confirm(); return timeApi.state(); }); clearIdle(); }}
          onPauseAt={() => { const at = new Date(idleSince * 1000).toISOString(); clearIdle(); void act(() => timeApi.pause(at)); }} />
      )}
      {closed && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-sunken px-4 py-3 text-sm text-ink">
          <span>Timer “{closed.title}” dihentikan otomatis pukul <b>{hm(closed.ended_at!)}</b> karena {autoText(closed.auto_reason)}.</span>
          {closed.kind === 'focus' && closed.task_id && <button className="btn btn-sm" disabled={busy} onClick={() => start(closed.task_id!)}>Lanjutkan</button>}
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] gap-4 max-[900px]:grid-cols-1">
        <section className="card flex flex-col items-center justify-center gap-3 py-8 text-center" aria-label="Timer">
          <span className={`badge ${running ? (onBreak ? 'bg-warn-soft text-warn' : 'bg-primary-soft text-primary-dark') : 'bg-neutral-soft text-muted'}`}>
            <i className={`inline-block h-1.5 w-1.5 rounded-full ${running ? (onBreak ? 'bg-warn' : 'bg-primary') : 'bg-muted'}`} />
            {running ? (onBreak ? 'Istirahat' : 'Sedang bekerja') : 'Belum ada sesi berjalan'}
          </span>
          {running ? (
            <>
              <p className="section-head">{onBreak ? 'SEDANG ISTIRAHAT' : 'AKTIVITAS SEKARANG'}</p>
              <h2 className="max-w-full truncate px-4 text-[22px] font-semibold text-ink" title={running.title}>{onBreak ? 'Istirahat' : running.title}</h2>
              {!onBreak && running.subtitle && <p className="-mt-2 text-sm text-muted">{running.subtitle}</p>}
              <p className="font-semibold tabular-nums tracking-tight text-ink" style={{ fontSize: 'clamp(40px, 7vw, 64px)', lineHeight: 1.1 }} role="timer" aria-label={`Durasi ${fmtDurLong(secs)}`}>{fmtClock(secs)}</p>
              <p className="text-xs text-muted">{onBreak ? `Istirahat berjalan · fokus di tugas ini ${fmtDurShort(state.focus_base ?? 0)}` : 'Total fokus di tugas ini · tidak ada batas waktu'}</p>
              <div className="flex divide-x divide-line rounded-2xl bg-sunken px-2 py-3 text-left">
                <div className="px-5"><p className="text-[11px] text-muted">Fokus hari ini</p><p className="text-sm font-semibold text-ink">{fmtDurLong(sum.focus)}</p></div>
                <div className="px-5"><p className="text-[11px] text-muted">Istirahat tercatat</p><p className="text-sm font-semibold text-ink">{fmtDurLong(sum.rest)}</p></div>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {onBreak ? (
                  <>
                    <button className="btn btn-primary" disabled={busy || !running?.task_id} onClick={() => running?.task_id && start(running.task_id)}><Icon name="arrow" className="h-4 w-4" />Kembali bekerja</button>
                    <button className="btn" disabled={busy} onClick={() => act(() => timeApi.stop())}>Akhiri</button>
                  </>
                ) : (
                  <>
                    <button className="btn" disabled={busy} onClick={() => act(() => timeApi.pause())}><span aria-hidden className="font-bold">❚❚</span>Jeda</button>
                    <button className="btn" disabled={busy} onClick={() => act(() => timeApi.break())}><Icon name="clock" className="h-4 w-4" />Istirahat</button>
                    <button className="btn btn-primary" disabled={busy} onClick={() => act(() => timeApi.stop())}><Icon name="check" className="h-4 w-4" />Selesai</button>
                  </>
                )}
              </div>
              {!onBreak && (switching ? (
                <div className="flex w-full max-w-sm gap-2">
                  <SwitchPicker current={running.task_id} value={switchTask} onChange={setSwitchTask} />
                  <button className="btn btn-primary" disabled={busy || !switchTask} onClick={() => start(switchTask)}>Ganti</button>
                </div>
              ) : (
                <button className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink" onClick={() => setSwitching(true)}><Icon name="refresh" className="h-3.5 w-3.5" />Ganti aktivitas tanpa kehilangan riwayat</button>
              ))}
            </>
          ) : (
            <>
              <h2 className="text-[22px] font-semibold text-ink">Mulai sesi fokus</h2>
              <p className="-mt-1 max-w-xs text-sm text-muted">Fokus hari ini {fmtDurLong(sum.focus)} · Istirahat {fmtDurLong(sum.rest)}</p>
              <StartForm initial={resumeFrom} busy={busy} onStart={start} />
            </>
          )}
        </section>
        <TodayPanel state={state} nowMs={nowMs} />
      </div>
    </div>
  );
}
