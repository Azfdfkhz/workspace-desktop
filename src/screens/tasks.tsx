import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ipc, on, errMsg, type Me, type Notif, type Priority, type Status, type TaskDetail, type TaskSummary, type View } from '../lib/ipc';
import { Empty, ErrorBox, Field, Header, Info, PRIORITY_LABEL, Skeleton, Spinner, StatusBadge, STATUS_LABEL, fmtDate, fmtSize, useAsync, useBusy, Confirm } from '../ui';
import Icon from '../components/Icon';
import { ago, dueLabel, greeting, inThisWeek, initials } from '../lib/format';
import { useTimeState } from '../lib/time';
import { ManageCard } from './taskmanage';
import { SheetLinkCard } from '../components/SheetLinkCard';
import type { SheetLink } from '../island/model';
import { fmtClock, fmtDurLong, sessionSecs, totals } from '../lib/timefmt';

type Go = (view: View, id?: string) => void;
const ACTIVE = 'not_started,todo,in_progress,in_review,revision';
const ALL = `${ACTIVE},completed`;
const q = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');

/** One row of the Calm task list: title + "project · PIC", [priority], status pill, due, [checklist progress]. The whole row opens the task. */
function TaskRow({ t, onOpen, full = false }: { t: TaskSummary; onOpen: () => void; full?: boolean }) {
  const pic = t.assignees[0]?.display_name.split(/\s+/)[0];
  const sub = [t.project?.name, pic].filter(Boolean).join(' · ');
  return (
    <li className="border-t border-line first:border-t-0">
      <button onClick={onOpen} className="flex w-full items-center gap-4 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-sunken/60">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-tight text-ink">{t.title}</span>
          {sub && <span className="mt-0.5 block truncate text-xs text-muted">{sub}</span>}
        </span>
        {full && <span className="hidden shrink-0 text-xs text-muted min-[760px]:block">Prioritas {PRIORITY_LABEL[t.priority]}</span>}
        <span className="flex w-[104px] shrink-0"><StatusBadge s={t.status} /></span>
        <span className={`w-[104px] shrink-0 text-right text-xs ${t.overdue ? 'font-medium text-bad' : 'text-muted'}`} title={t.overdue ? 'Terlambat' : undefined}>{t.due_at ? dueLabel(t.due_at) : '—'}</span>
        {full && <span className="hidden w-14 shrink-0 text-right text-xs text-muted min-[760px]:block">{t.progress ? `${t.progress.done} dari ${t.progress.total}` : ''}</span>}
      </button>
    </li>
  );
}

/* ---------------- Beranda ---------------- */
export function Home({ me, go, onMe }: { me: Me; go: Go; onMe: (m: Me) => void }) {
  const tasks = useAsync(() => ipc.api<{ items: TaskSummary[] }>('GET', `/api/desktop/tasks?${q({ scope: 'mine', status: ACTIVE, limit: 5 })}`), [], 'home.tasks');
  // "Selesai minggu ini": the API has no counter, so count my completed tasks (last 50) updated this WIB week.
  const done = useAsync(() => ipc.api<{ items: TaskSummary[] }>('GET', `/api/desktop/tasks?${q({ scope: 'mine', status: 'completed', limit: 50 })}`), [], 'home.done');
  const notifs = useAsync(() => ipc.api<{ items: Notif[] }>('GET', '/api/desktop/notifications?limit=3'), [], 'home.notifs');
  const time = useTimeState();
  const refreshed = useRef(false);
  useEffect(() => { if (!refreshed.current) { refreshed.current = true; ipc.refreshMe().then(onMe).catch(() => {}); } }, [onMe]);
  const mgr = me.role !== 'member';
  const items = tasks.data?.items ?? [];
  const next = items.filter((t) => t.due_at && !t.overdue).sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!))[0];
  const first = me.user.display_name.split(/\s+/)[0];
  const st = me.stats;
  const doneWeek = done.data ? done.data.items.filter((t) => t.updated_at && inThisWeek(t.updated_at)).length : null;
  const stats: [string, number | null][] = [['Aktif', st.open], ['Direview', st.in_review], ['Perlu revisi', st.revision], ['Selesai minggu ini', doneWeek]];
  const run = time.state?.running ?? null;

  return (
    <div className="scroll h-full min-h-0 pr-1">
      <Header title={`${greeting()}, ${first}`} sub="Berikut hal yang perlu kamu perhatikan hari ini."
        right={mgr ? <button className="btn btn-primary min-h-11 px-5" onClick={() => go('create')}><Icon name="plus" className="h-4 w-4" />Buat tugas</button> : undefined} />

      <section aria-label="Ringkasan" className="grid grid-cols-2 gap-y-3 sm:grid-cols-4">
        {stats.map(([l, n], i) => (
          <button key={l} onClick={() => go('tasks')} className={`px-4 text-left ${i > 0 ? 'sm:border-l sm:border-line' : 'pl-0'}`}>
            <span className="block text-[13px] text-muted">{l}</span>
            <span className="block text-[26px] font-semibold leading-tight text-ink">{n ?? '—'}</span>
          </button>))}
      </section>

      {run && (
        <button onClick={() => go('focus')} className="mt-4 flex w-full items-center gap-4 rounded-2xl bg-primary-soft px-5 py-3 text-left" aria-label="Buka Focus Workspace">
          <i aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${run.kind === 'break' ? 'bg-warn' : 'bg-primary'}`} />
          <span className="min-w-0 flex-1"><span className="block text-xs text-muted">{run.kind === 'break' ? 'Sedang istirahat' : 'Sedang dikerjakan'}</span><span className="block truncate text-sm font-semibold text-ink">{run.kind === 'break' ? 'Istirahat' : run.title}</span></span>
          <span className="shrink-0 text-base font-semibold tabular-nums text-ink">{fmtClock(sessionSecs(run, time.nowMs))}</span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-ink"><Icon name="arrow" className="h-4 w-4" />Buka Focus</span>
        </button>)}

      <div className="mt-4 grid gap-4 pb-2 min-[900px]:grid-cols-[minmax(0,1fr)_270px]">
        <section aria-label="My Tasks" className="card !p-5">
          <div className="mb-1 flex items-center justify-between gap-3 border-b border-line pb-2"><h2 className="text-base font-semibold text-ink">My Tasks</h2><button className="text-sm font-medium text-primary-dark hover:underline" onClick={() => go('tasks')}>Lihat semua</button></div>
          {tasks.loading ? <Skeleton rows={3} /> : tasks.error ? <ErrorBox msg={tasks.error} onRetry={tasks.reload} /> : items.length === 0 ? <Empty>Tidak ada tugas aktif.</Empty>
            : <ul>{items.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} onOpen={() => go('task', t.id)} />)}</ul>}
        </section>
        <div className="min-w-0 space-y-4">
          <section aria-label="Deadline terdekat" className="rounded-3xl bg-sunken p-5">
            <p className="text-xs text-muted">Upcoming Deadline</p>
            {next ? (<><button className="mt-2 block max-w-full truncate text-left text-sm font-semibold text-ink hover:underline" onClick={() => go('task', next.id)}>{next.title}</button>
              <p className="mt-1 text-xs leading-5 text-muted">{dueLabel(next.due_at!)} · informasi, bukan hitung mundur</p></>)
              : <p className="mt-2 text-sm text-muted">{tasks.loading ? 'Memuat…' : 'Tidak ada deadline mendatang.'}</p>}
          </section>
          <section aria-label="Notifikasi terbaru" className="card !p-5">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold text-ink">Notifikasi terbaru</h2><button className="text-xs font-medium text-primary-dark hover:underline" onClick={() => go('notifications')}>Semua</button></div>
            {notifs.data?.items.length ? <ul className="space-y-3">{notifs.data.items.map((n) => (
              <li key={n.id} className="flex items-start gap-2.5"><span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.read_at ? 'bg-line-strong' : 'bg-primary'}`} /><div className="min-w-0"><p className={`text-[13px] leading-snug ${n.read_at ? 'text-muted' : 'font-medium text-ink'}`}>{n.title}</p><p className="text-xs text-muted">{ago(n.created_at)}</p></div></li>))}</ul>
              : <p className="text-sm text-muted">{notifs.loading ? 'Memuat…' : 'Tidak ada notifikasi.'}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Tugas ---------------- */
const FILTERS: { v: string; l: string }[] = [
  { v: ALL, l: 'Semua' }, { v: 'todo,not_started', l: 'To do' }, { v: 'in_progress', l: 'Dikerjakan' }, { v: 'in_review', l: 'Direview' }, { v: 'revision', l: 'Revisi' }, { v: 'completed', l: 'Selesai' },
];
/** Last list per (scope, status, search): reopening Tugas shows it at once and refreshes underneath. */
const listCache = new Map<string, { items: TaskSummary[]; more: boolean }>();
const listKey = (scope: string, status: string, search: string) => `${scope}|${status}|${search}`;
export const clearListCache = () => listCache.clear();
export function TaskList({ me, go }: { me: Me; go: Go }) {
  const mgr = me.role !== 'member';
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [status, setStatus] = useState(ALL);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<TaskSummary[]>(() => listCache.get(listKey('mine', ALL, ''))?.items ?? []);
  const [more, setMore] = useState(() => listCache.get(listKey('mine', ALL, ''))?.more ?? false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);

  const load = (offset: number) => {
    const my = ++seq.current; setLoading(true); setErr(null);
    ipc.api<{ items: TaskSummary[]; has_more: boolean }>('GET', `/api/desktop/tasks?${q({ scope, status, q: search.trim() || undefined, limit: 20, offset })}`)
      .then((r) => { if (my !== seq.current) return; setItems((cur) => { const next = offset ? [...cur, ...r.items] : r.items; listCache.set(listKey(scope, status, search.trim()), { items: next, more: r.has_more }); return next; }); setMore(r.has_more); })
      .catch((e) => { if (my === seq.current) setErr(errMsg(e)); })
      .finally(() => { if (my === seq.current) setLoading(false); });
  };
  useEffect(() => { const t = setTimeout(() => load(0), search ? 300 : 0); return () => clearTimeout(t); }, [scope, status, search]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title="Tugas" sub={mgr && scope === 'all' ? 'Semua pekerjaan di workspace' : 'Pekerjaan yang ditugaskan kepadamu'}
        right={mgr ? <button className="btn btn-primary" onClick={() => go('create')}><Icon name="plus" className="h-4 w-4" />Baru</button> : undefined} />
      <div className="mb-3 flex flex-none flex-wrap items-center justify-between gap-3">
        {mgr ? <div role="tablist" className="seg">{(['mine', 'all'] as const).map((s) => (
          <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s)}>{s === 'mine' ? 'My Tasks' : 'Semua'}</button>))}</div> : <span />}
        <label className="relative block w-64 max-w-full"><span className="sr-only">Cari tugas</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input className="input !pl-9" type="search" placeholder="Cari task…" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      </div>
      <div className="mb-3 flex flex-none flex-wrap gap-2" role="group" aria-label="Filter status">{FILTERS.map((f) => (
        <button key={f.l} aria-pressed={status === f.v} onClick={() => setStatus(f.v)} className="pill">{f.l}</button>))}</div>
      <div className="card scroll min-h-0 flex-1 !p-3">
        <ErrorBox msg={err} onRetry={() => load(0)} />
        <ul aria-busy={loading}>{items.map((t) => <TaskRow key={t.id} t={t} full onOpen={() => go('task', t.id)} />)}</ul>
        {loading && items.length === 0 && <Skeleton rows={5} />}
        {!loading && !err && items.length === 0 && <Empty>Tidak ada tugas.</Empty>}
        {more && <button className="btn mt-2 w-full" disabled={loading} onClick={() => load(items.length)}>Muat lagi</button>}
      </div>
    </div>
  );
}

/* ---------------- Detail Tugas ---------------- */
export function TaskDetailView({ id, me, onBack, go }: { id: string; me: Me; onBack: () => void; go: Go }) {
  const d = useAsync(() => ipc.api<TaskDetail>('GET', `/api/desktop/tasks/${id}`), [id], `task.${id}`);
  const time = useTimeState();
  const [submitting, setSubmitting] = useState(false);
  const [menu, setMenu] = useState(false);
  const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const [comment, setComment] = useState(''); const [feedback, setFeedback] = useState(''); const [confirm, setConfirm] = useState<Status | null>(null);
  const { busy, run } = useBusy();
  const t = d.data;

  const act = (fn: () => Promise<unknown>, ok: string) => run(async () => {
    setErr(null); setMsg(null);
    try { await fn(); setMsg(ok); d.reload(); } catch (e) { setErr(errMsg(e)); }
  });

  if (submitting && t) return <SubmitWork task={t} onBack={() => setSubmitting(false)} onDone={() => { setSubmitting(false); setMsg('Hasil pekerjaan terkirim untuk direview.'); d.reload(); }} />;
  const submitLabel = t?.status === 'revision' ? 'Kirim ulang' : me.role !== 'member' ? 'Kirim hasil' : 'Kirim untuk review';
  const tracked = time.state ? totals(time.state.sessions.filter((s) => s.task_id === id), time.nowMs).focus : null;
  const setStatus = (s: Status) => { setMenu(false); if (s === 'cancelled') setConfirm(s); else void act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/status`, { to: s }), `Status menjadi ${STATUS_LABEL[s]}.`); };
  const fileRow = (key: string, name: string, sub: string) => (
    <div key={key} className="flex items-center gap-3 rounded-2xl bg-sunken p-3"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted"><Icon name="file" className="h-5 w-5" /></span>
      <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{name}</p><p className="truncate text-xs text-muted">{sub}</p></div></div>
  );
  const h2 = 'text-[15px] font-semibold text-ink';
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title={t?.title ?? 'Detail tugas'} onBack={onBack} backLabel="Tugas"
        sub={t ? <span className="flex flex-wrap items-center gap-2.5"><StatusBadge s={t.status} />{t.project && <span className="text-[13px]">{t.project.name}</span>}</span> : undefined}
        right={<div className="flex items-center gap-2">
          {t && t.allowed_status.length > 0 && (
            <div className="relative">
              <button className="btn" aria-haspopup="menu" aria-expanded={menu} disabled={busy} onClick={() => setMenu((m) => !m)}><Icon name="chevron" className="h-4 w-4" />Ubah status</button>
              {menu && <div role="menu" className="absolute right-0 top-full z-20 mt-1 min-w-[170px] rounded-2xl border border-line bg-surface p-1.5 shadow-float">
                {t.allowed_status.map((s) => <button key={s} role="menuitem" className={`block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-sunken ${s === 'cancelled' ? 'text-bad' : 'text-ink'}`} onClick={() => setStatus(s)}>{STATUS_LABEL[s]}</button>)}
              </div>}
            </div>)}
          {t?.can_submit && <button className="btn btn-primary" onClick={() => setSubmitting(true)}><Icon name="arrow" className="h-4 w-4" />{submitLabel}</button>}
          <button className="btn btn-icon" aria-label="Buka di Workspace web" title="Buka di Workspace web" onClick={() => ipc.openWeb(`/tasks/${id}`).catch(() => {})}><Icon name="external" className="h-4 w-4" /></button>
        </div>} />
      <div className="scroll min-h-0 flex-1 pr-1">
        {d.loading && !t && <Spinner />}
        <div className="space-y-3 empty:hidden"><ErrorBox msg={d.error ?? err} onRetry={d.error ? d.reload : undefined} /><Info msg={msg} />
          {confirm && <Confirm text="Batalkan task ini?" onNo={() => setConfirm(null)} onYes={() => { const c = confirm; setConfirm(null); void act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/status`, { to: c }), 'Task dibatalkan.'); }} />}</div>
        {t && (
          <div className="mt-1 grid gap-4 pb-2 min-[860px]:grid-cols-[minmax(0,1fr)_250px]">
            <div className="min-w-0 space-y-4">
              <section className="card"><h2 className={h2}>Deskripsi</h2>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted">{t.description || 'Tidak ada deskripsi.'}</p></section>

              {t.latest_review && (
                <div className={`rounded-2xl border p-4 ${t.latest_review.decision === 'revision_requested' ? 'border-warn bg-warn-soft' : 'border-ok bg-ok-soft'}`}>
                  <p className="text-xs font-semibold text-ink">{t.latest_review.decision === 'approved' ? '✓ Disetujui' : '↻ Revisi diminta'} oleh {t.latest_review.reviewer_name} · {fmtDate(t.latest_review.reviewed_at)}</p>
                  {t.latest_review.feedback && <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{t.latest_review.feedback}</p>}
                </div>)}

              {t.checklist.length > 0 && (
                <section aria-label="Checklist" className="card"><div className="flex items-center justify-between"><h2 className={h2}>Checklist</h2><span className="text-xs text-muted">{t.checklist.filter((c) => c.done).length} dari {t.checklist.length}</span></div>
                  <div className="mt-2">{t.checklist.map((c) => (
                    <label key={c.id} className="flex cursor-pointer items-center gap-3 py-2 text-sm"><input type="checkbox" className="h-[18px] w-[18px] rounded" checked={c.done} disabled={busy}
                      onChange={(e) => act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/checklist/${c.id}`, { done: e.target.checked }), 'Checklist diperbarui.')} />
                      <span className={c.done ? 'text-muted line-through' : 'text-ink'}>{c.title}</span></label>))}</div></section>)}

              {t.references.length > 0 && <section className="card space-y-2"><h2 className={h2}>Referensi</h2>{t.references.map((a) => fileRow(a.id, a.file_name ?? a.external_url ?? '', fmtSize(a.file_size)))}</section>}

              {t.latest_submission && (
                <section className="card space-y-2"><h2 className={h2}>Submission #{t.latest_submission.number}</h2>
                  <p className="text-xs text-muted">{t.latest_submission.submitted_by_name} · {fmtDate(t.latest_submission.submitted_at)}</p>
                  {t.latest_submission.message && <p className="whitespace-pre-wrap text-sm text-ink">{t.latest_submission.message}</p>}
                  {t.latest_submission.attachments.map((a) => fileRow(a.id, a.file_name ?? a.external_url ?? '', a.text_preview ?? fmtSize(a.file_size)))}</section>)}

              {t.can_review && t.latest_submission && t.status === 'in_review' && (
                <section className="card space-y-3"><h2 className={h2}>Review submission #{t.latest_submission.number}</h2>
                  <label className="sr-only" htmlFor="fb">Feedback</label><textarea id="fb" className="input" rows={2} placeholder="Feedback (wajib untuk revisi)" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
                  <div className="flex gap-2"><button className="btn btn-primary flex-1" disabled={busy} onClick={() => act(() => ipc.api('POST', `/api/desktop/tasks/${id}/review`, { submission_id: t.latest_submission!.id, decision: 'approved', feedback }), 'Submission disetujui.')}>✓ Setujui</button>
                    <button className="btn flex-1" disabled={busy || !feedback.trim()} onClick={() => act(() => ipc.api('POST', `/api/desktop/tasks/${id}/review`, { submission_id: t.latest_submission!.id, decision: 'revision_requested', feedback }), 'Revisi diminta.')}>↻ Minta revisi</button></div></section>)}

              <section className="card" aria-label="Komentar"><h2 className={h2}>Komentar</h2>
                <div className="mt-3 space-y-3">{t.comments.slice(-5).map((c) => (
                  <div key={c.id} className="flex gap-2.5"><span aria-hidden className="avatar-sage h-7 w-7 text-[10px]">{initials(c.author)}</span>
                    <div className="min-w-0"><p className="text-xs text-muted">{c.author} · {ago(c.created_at)}</p><p className="whitespace-pre-wrap text-sm text-ink">{c.body}</p></div></div>))}</div>
                <form className="mt-3 flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!comment.trim()) return; const b = comment.trim(); act(async () => { await ipc.api('POST', `/api/desktop/tasks/${id}/comments`, { body: b }); setComment(''); }, 'Komentar terkirim.'); }}>
                  <input className="input !bg-canvas" aria-label="Komentar baru" placeholder="Tulis komentar…" value={comment} onChange={(e) => setComment(e.target.value)} />
                  {comment.trim() && <button className="btn btn-primary" disabled={busy}>Kirim</button>}</form></section>
            </div>

            <aside className="min-w-0 space-y-4">
              <section className="card" aria-label="Detail"><h2 className={h2}>Detail</h2>
                <dl className="mt-3 space-y-3 text-sm">
                  <div><dt className="text-xs text-muted">PIC</dt><dd className="font-medium text-ink">{t.assignees.map((a) => a.display_name).join(', ') || '—'}</dd></div>
                  <div><dt className="text-xs text-muted">Prioritas</dt><dd className="font-medium text-ink">{PRIORITY_LABEL[t.priority]}</dd></div>
                  <div><dt className="text-xs text-muted">Deadline</dt><dd className={`font-medium ${t.overdue ? 'text-bad' : 'text-ink'}`}>{t.due_at ? dueLabel(t.due_at) : '—'}{t.overdue ? ' · terlambat' : ''}</dd></div>
                  <div><dt className="text-xs text-muted">Project</dt><dd className="font-medium text-ink">{t.project?.name ?? '—'}</dd></div>
                </dl></section>
              {me.role !== 'member' && <ManageCard key={`${t.id}.${t.updated_at ?? ''}.${t.checklist.length}`} task={t} onChanged={d.reload} onGone={onBack} />}
              <section className="rounded-3xl bg-sunken p-5" aria-label="Waktu tercatat">
                <p className="text-xs text-muted">Waktu tercatat hari ini</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-ink" title={tracked !== null ? fmtDurLong(tracked) : undefined}>{tracked !== null ? fmtClock(tracked) : '—'}</p>
                <button className="mt-3 text-xs font-medium text-primary-dark hover:underline" onClick={() => go('focus')}>Buka Focus Workspace →</button>
              </section>
            </aside>
          </div>)}
      </div>
    </div>
  );
}

/* ---------------- Buat Tugas ---------------- */
const PRIORITIES: [Priority, string][] = [['low', 'Rendah'], ['medium', 'Sedang'], ['high', 'Tinggi'], ['urgent', 'Mendesak']];
export function CreateTask({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const meta = useAsync(() => ipc.api<{ members: { user_id: string; display_name: string; email: string }[]; projects: { id: string; name: string }[] }>('GET', '/api/desktop/meta'), []);
  const [title, setTitle] = useState(''); const [desc, setDesc] = useState(''); const [prio, setPrio] = useState<Priority>('medium');
  const [due, setDue] = useState(''); const [project, setProject] = useState(''); const [assignees, setAssignees] = useState<string[]>([]); const [checklist, setChecklist] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetLink | null>(null); const [sheetProblem, setSheetProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; warning: string } | null>(null);
  const { busy, run } = useBusy();

  const submit = (e: FormEvent) => { e.preventDefault(); setErr(null);
    if (!title.trim()) return setErr('Judul wajib diisi.');
    if (sheetProblem) return setErr(sheetProblem);
    // The field says WIB: read the typed time as UTC+7 regardless of this computer's time zone.
    const dueIso = due ? new Date(`${due.length === 16 ? `${due}:00` : due}+07:00`).toISOString() : undefined;
    run(async () => { try {
      const r = await ipc.api<{ id: string; sheet_warning?: string | null }>('POST', '/api/desktop/tasks', {
        title: title.trim(), description: desc.trim() || undefined, priority: prio, due_at: dueIso,
        project_id: project || undefined, assignee_ids: assignees, checklist: checklist.split('\n').map((s) => s.trim()).filter(Boolean),
        sheet: sheet ?? undefined });
      // The task is saved either way; a Sheets failure is only a warning (same as the web).
      if (r.sheet_warning) setSaved({ id: r.id, warning: r.sheet_warning }); else onCreated(r.id);
    } catch (x) { setErr(errMsg(x)); } });
  };
  if (saved) return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title="Tugas disimpan" sub="Spreadsheet belum diperbarui" onBack={() => onCreated(saved.id)} backLabel="Tugas" />
      <ErrorBox msg={`Tugas tersimpan, tetapi baris Spreadsheet gagal diperbarui: ${saved.warning}`} />
      <div className="pt-4"><button className="btn btn-primary min-h-11 px-6" onClick={() => onCreated(saved.id)}>Buka tugas</button></div>
    </div>
  );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title="Buat tugas" sub="Tulis brief singkat, sisanya bisa menyusul" onBack={onBack} backLabel="Tugas" />
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <div className="scroll min-h-0 flex-1 pr-1">
          <ErrorBox msg={err ?? meta.error} />
          <div className="grid gap-x-5 gap-y-4 min-[860px]:grid-cols-2">
            <div className="min-w-0 space-y-4">
              <Field label="Judul *" id="t"><input id="t" className="input" placeholder="Apa yang harus dikerjakan?" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus /></Field>
              <Field label="Deskripsi" id="d"><textarea id="d" className="input" rows={4} placeholder="Tujuan, acuan, dan hasil yang diharapkan" value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
              <Field label="Checklist (satu item per baris)" id="c"><textarea id="c" className="input" rows={4} value={checklist} onChange={(e) => setChecklist(e.target.value)} /></Field>
              <SheetLinkCard disabled={busy} onChange={(l, p) => { setSheet(l); setSheetProblem(p); }} />
            </div>
            <div className="min-w-0 space-y-4">
              <Field label="Project" id="pr"><select id="pr" className="input" value={project} onChange={(e) => setProject(e.target.value)}><option value="">Tanpa project</option>{meta.data?.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <div><span className="label" id="prio-l">Prioritas</span>
                <div role="group" aria-labelledby="prio-l" className="seg">{PRIORITIES.map(([v, l]) => <button key={v} type="button" aria-pressed={prio === v} onClick={() => setPrio(v)}>{l}</button>)}</div></div>
              <Field label="Deadline (WIB)" id="dd"><input id="dd" type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
              <div><span className="label" id="pic-l">Assignee / PIC · pilih satu atau lebih</span>
                {meta.loading ? <Spinner /> : meta.data?.members.length ? <div role="group" aria-labelledby="pic-l" className="flex flex-wrap gap-2">{meta.data.members.map((m) => {
                  const on_ = assignees.includes(m.user_id);
                  return <button key={m.user_id} type="button" className="chip-pick" aria-pressed={on_} title={m.email}
                    onClick={() => setAssignees((a) => (on_ ? a.filter((x) => x !== m.user_id) : [...a, m.user_id]))}>{on_ && <Icon name="check" className="h-3.5 w-3.5" />}{m.display_name.split(/\s+/)[0]}</button>;
                })}</div> : <p className="text-sm text-muted">Belum ada Member aktif.</p>}</div>
            </div>
          </div>
        </div>
        <div className="flex flex-none items-center justify-end gap-3 pt-4">
          <button type="button" className="px-4 text-sm font-semibold text-ink hover:underline" onClick={onBack} disabled={busy}>Batal</button>
          <button className="btn btn-primary min-h-11 px-6" disabled={busy}><Icon name="check" className="h-4 w-4" />{busy ? 'Menyimpan…' : 'Simpan tugas'}</button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- Submit work ---------------- */
type PickedFile = { path: string; name: string; size: number; version_id?: string };
function SubmitWork({ task, onBack, onDone }: { task: TaskDetail; onBack: () => void; onDone: () => void }) {
  const [tab, setTab] = useState<'file' | 'text' | 'link'>('file');
  const [files, setFiles] = useState<PickedFile[]>([]); const [text, setText] = useState(''); const [link, setLink] = useState(''); const [message, setMessage] = useState('');
  const [progress, setProgress] = useState<Record<string, number>>({}); const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();
  const filesRef = useRef(files); filesRef.current = files;

  // Files/link dropped on the Dynamic Island: pick them up once, then clear so they are not attached twice.
  useEffect(() => {
    ipc.pendingDrop().then((p) => {
      if (!p) return;
      const dropped = p.files ?? [];
      if (dropped.length) setFiles((cur) => [...cur, ...dropped.filter((f) => !cur.some((x) => x.path === f.path))]);
      if (p.link) { setLink(p.link); if (!dropped.length) setTab('link'); }
      ipc.clearPendingDrop().catch(() => {});
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const p = on<{ path: string; sent: number; total: number }>('upload-progress', (e) => setProgress((cur) => ({ ...cur, [e.path]: e.total ? Math.round((e.sent / e.total) * 100) : 0 })));
    return () => { p.then((f) => f()).catch(() => {}); };
  }, []);

  const pick = async () => { setErr(null); try { const f = await ipc.pickFile(); if (f && !files.some((x) => x.path === f.path)) setFiles((c) => [...c, f]); } catch (e) { setErr(errMsg(e)); } };
  const hasContent = files.length > 0 || text.trim() !== '' || link.trim() !== '' || message.trim() !== '';

  const submit = () => run(async () => {
    setErr(null);
    if (link.trim() && !/^https?:\/\//i.test(link.trim())) return setErr('Tautan harus diawali http:// atau https://');
    try {
      // upload sequentially; completed uploads keep their version_id so Retry never re-uploads (no duplicates)
      for (const f of filesRef.current) {
        if (f.version_id) continue;
        const r = await ipc.uploadFile(task.id, f.path);
        setFiles((cur) => cur.map((x) => (x.path === f.path ? { ...x, version_id: r.version_id } : x)));
        filesRef.current = filesRef.current.map((x) => (x.path === f.path ? { ...x, version_id: r.version_id } : x));
      }
      await ipc.api('POST', '/api/desktop/submissions', {
        task_id: task.id, message: message.trim() || undefined, text: text.trim() || undefined, link: link.trim() || undefined,
        version_ids: filesRef.current.map((x) => x.version_id).filter(Boolean) });
      onDone();
    } catch (e) { setErr(`${errMsg(e)} — data Anda belum terkirim. Tekan "Kirim" untuk mencoba lagi.`); }
  });

  return (
    <div className="flex h-full flex-col"><Header title="Kirim hasil" sub={task.title} onBack={busy ? undefined : onBack} />
      <div className="scroll min-h-0 flex-1 space-y-4 pr-1">
        <ErrorBox msg={err} />
        <section className="space-y-4 rounded-[28px] bg-surface p-5 md:p-6">
          <div role="tablist" className="flex gap-2.5">{(['file', 'text', 'link'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className="pill">{t === 'file' ? 'File' : t === 'text' ? 'Teks' : 'Tautan'}</button>))}</div>
          {tab === 'file' && (<div className="space-y-3">
            <button className="flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-line bg-sunken px-4 py-8 text-sm font-medium text-ink transition-colors hover:border-primary hover:bg-primary-soft/40 disabled:opacity-40" onClick={pick} disabled={busy}><Icon name="upload" className="h-6 w-6 text-primary" />Pilih file…</button>
            <p className="text-xs text-muted">File dikirim ke Google Drive tim (semua jenis file, tanpa batas 10 MB). Jika Drive belum terhubung: maks. 10 MB · pdf, gambar, txt, md, docx, xlsx, pptx.</p>
            {files.map((f) => (<div key={f.path} className="space-y-2 rounded-2xl bg-sunken p-3"><div className="flex justify-between gap-2"><span className="truncate text-sm font-semibold text-ink">{f.name}</span><span className="text-xs text-muted">{fmtSize(f.size)}</span></div>
              {f.version_id ? <p className="text-xs font-medium text-ok">✓ Terunggah</p> : busy && progress[f.path] !== undefined ? <div role="progressbar" aria-valuenow={progress[f.path]} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded bg-line"><div className="h-full rounded bg-primary-deep" style={{ width: `${progress[f.path]}%` }} /></div> : !busy && <button className="text-xs font-medium text-bad underline" onClick={() => setFiles((c) => c.filter((x) => x.path !== f.path))}>Hapus</button>}
              {busy && progress[f.path] !== undefined && !f.version_id && <p className="text-xs text-muted">{progress[f.path]}%</p>}</div>))}</div>)}
          {tab === 'text' && <Field label="Teks hasil pekerjaan" id="tx"><textarea id="tx" className="input" rows={6} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
          {tab === 'link' && <Field label="Tautan eksternal" id="lk"><input id="lk" type="url" className="input" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} /></Field>}
          <Field label="Pesan untuk reviewer (opsional)" id="ms"><textarea id="ms" className="input" rows={2} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        </section>
        <p className="text-xs text-muted">{files.length} file{text.trim() ? ' · teks' : ''}{link.trim() ? ' · tautan' : ''} akan dikirim.</p>
        <button className="btn btn-primary w-full" disabled={busy || !hasContent} onClick={submit}>{busy ? 'Mengirim…' : err ? 'Kirim ulang' : 'Kirim untuk review'}</button>
      </div>
    </div>
  );
}
