import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ipc, on, errMsg, type Me, type Notif, type Priority, type Status, type TaskDetail, type TaskSummary, type View } from '../lib/ipc';
import { Empty, ErrorBox, Field, Header, Info, PriorityBadge, RING, Spinner, StatusBadge, STATUS_LABEL, fmtDate, fmtSize, useAsync, useBusy, Confirm } from '../ui';
import Icon from '../components/Icon';
import HeroArt from '../components/HeroArt';
import TaskStepper from '../components/TaskStepper';
import { colorFor, dueLabel, greeting } from '../lib/format';

type Go = (view: View, id?: string) => void;
const ACTIVE = 'not_started,todo,in_progress,in_review,revision';
const q = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');

/** Website TugasRow: status ring · title · project dot · due · badge · action. Title and action both open the task. */
function TaskRow({ t, onOpen }: { t: TaskSummary; onOpen: () => void }) {
  const action = t.status === 'revision' ? ['Lihat revisi', true] : t.status === 'in_progress' ? ['Submit', true] : ['Lihat', false];
  return (
    <li className="flex flex-wrap items-center gap-3.5 border-t border-line/70 py-3.5 first:border-t-0">
      <span aria-hidden className={`h-5 w-5 shrink-0 rounded-full border-2 ${t.overdue ? 'border-bad' : RING[t.status] ?? 'border-faint'}`} />
      <div className="min-w-0 flex-1 basis-48">
        <button onClick={onOpen} className="block max-w-full truncate text-left text-sm font-semibold leading-tight text-ink hover:underline">{t.title}</button>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] leading-tight text-muted">
          {t.project && <><span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colorFor(t.project.id) }} /><span className="truncate">{t.project.name}</span><span aria-hidden>·</span></>}
          {t.due_at ? <span className={t.overdue ? 'font-medium text-bad' : ''}>{dueLabel(t.due_at)}{t.overdue ? ' · terlambat' : t.status === 'in_review' ? ' · menunggu review' : ''}</span> : <span>Tanpa deadline</span>}
          {(t.priority === 'urgent' || t.priority === 'high') && <><span aria-hidden>·</span><PriorityBadge p={t.priority} /></>}
          {t.assignees.length > 0 && <><span aria-hidden>·</span><span className="truncate">PIC: {t.assignees.map((a) => a.display_name).join(', ')}</span></>}
        </p>
      </div>
      <StatusBadge s={t.status} />
      <button onClick={onOpen} className={`inline-flex h-7 shrink-0 items-center rounded-[10px] px-4 text-xs font-medium transition-colors ${action[1] ? 'bg-primary-deep text-on-primary hover:bg-forest' : 'border border-line bg-surface text-ink hover:bg-sunken'}`}>{action[0]}</button>
    </li>
  );
}

/* ---------------- Dashboard (website Dashboard, desktop data) ---------------- */
export function Home({ me, go, onMe }: { me: Me; go: Go; onMe: (m: Me) => void }) {
  const tasks = useAsync(() => ipc.api<{ items: TaskSummary[] }>('GET', `/api/desktop/tasks?${q({ scope: 'mine', status: ACTIVE, limit: 5 })}`), []);
  const notifs = useAsync(() => ipc.api<{ items: Notif[] }>('GET', '/api/desktop/notifications?limit=3'), []);
  const refreshed = useRef(false);
  useEffect(() => { if (!refreshed.current) { refreshed.current = true; ipc.refreshMe().then(onMe).catch(() => {}); } }, [onMe]);
  const mgr = me.role !== 'member';
  const items = tasks.data?.items ?? [];
  const upNext = items.filter((t) => t.due_at && !t.overdue).slice(0, 2);
  const first = me.user.display_name.split(/\s+/)[0];
  const st = me.stats;
  const sub = mgr ? `Ada ${st.open} tugas aktif di workspace, ${st.in_review} menunggu review.` : `Kamu punya ${st.open} tugas aktif, ${st.revision} butuh revisi.`;
  const stats: [string, number, string, string][] = [
    ['Tugas aktif', st.open, 'list', 'bg-primary-light text-primary'], ['Menunggu review', st.in_review, 'clock', 'bg-warn-soft text-warn'],
    ['Butuh revisi', st.revision, 'refresh', 'bg-warn-soft text-warn'], ['Terlambat', st.overdue, 'alert', 'bg-bad-soft text-bad'],
  ];
  return (
    <div className="scroll h-full min-h-0 pr-1">
      <div className="grid gap-6 pb-2 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <section className="relative overflow-hidden rounded-[32px] p-6 md:p-8" style={{ background: 'linear-gradient(135deg, rgb(var(--art-1)), rgb(var(--art-2)))' }}>
            <HeroArt className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] w-full" />
            <div className="relative z-10 grid gap-6 lg:grid-cols-[1fr_280px]">
              <div><h1 className="text-3xl font-bold tracking-tight text-ink">{greeting()}, {first}</h1><p className="mt-3 max-w-md text-base leading-snug text-muted">{sub}</p></div>
              <div className="rounded-[24px] bg-surface p-5 shadow-sm" aria-label="Deadline terdekat">
                <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">Up next</h2><span className="text-sm text-muted">Deadline</span></div>
                {tasks.loading ? <p className="text-sm text-muted">Memuat…</p> : upNext.length ? (
                  <ul className="space-y-3">{upNext.map((t) => (
                    <li key={t.id}><button className="flex w-full gap-3 text-left" onClick={() => go('task', t.id)}><span className="w-1 shrink-0 rounded-full" style={{ background: colorFor(t.project?.id ?? t.id) }} />
                      <span className="min-w-0"><span className="block truncate font-semibold text-ink">{t.title}</span><span className="text-sm text-muted">{dueLabel(t.due_at!)}</span></span></button></li>))}</ul>
                ) : <p className="text-sm text-muted">Tidak ada deadline mendatang.</p>}
              </div>
            </div>
            <div className="h-12 lg:h-16" aria-hidden />
          </section>

          <section aria-label="Ringkasan" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stats.map(([l, n, ic, tone]) => (
              <button key={l} onClick={() => go('tasks')} className="flex items-center gap-3 rounded-3xl bg-surface p-4 text-left transition-colors hover:bg-sunken">
                <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${tone}`}><Icon name={ic} className="h-6 w-6" /></span>
                <span><span className="block text-3xl font-bold leading-none text-ink">{n}</span><span className="text-sm text-muted">{l}</span></span>
              </button>))}
          </section>

          <section aria-label="My Tasks" className="rounded-[28px] bg-surface p-5 md:p-7">
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-2xl font-bold">{mgr ? 'Tugas workspace' : 'Tugas saya'}</h2><button className="link text-sm" onClick={() => go('tasks')}>Lihat semua</button></div>
            {tasks.loading ? <Spinner /> : tasks.error ? <ErrorBox msg={tasks.error} onRetry={tasks.reload} /> : items.length === 0 ? <Empty>Tidak ada tugas aktif.</Empty>
              : <ul>{items.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} onOpen={() => go('task', t.id)} />)}</ul>}
          </section>
        </div>

        <div className="min-w-0 space-y-6">
          <section aria-label="Notifikasi terbaru" className="rounded-[28px] bg-surface p-6">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-xl font-bold">Notifikasi terbaru</h2><button className="link text-sm" onClick={() => go('notifications')}>Semua</button></div>
            {notifs.data?.items.length ? <ul className="space-y-3">{notifs.data.items.map((n) => (
              <li key={n.id} className="flex items-start gap-3"><span aria-hidden className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-line-strong' : 'bg-bad'}`} /><div className="min-w-0"><p className={`text-sm leading-snug ${n.read_at ? 'text-muted' : 'font-medium text-ink'}`}>{n.title}</p><p className="text-xs text-muted">{fmtDate(n.created_at)}</p></div></li>))}</ul>
              : <p className="text-sm text-muted">Tidak ada notifikasi.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Task list ---------------- */
const FILTERS: { v: string; l: string }[] = [
  { v: ACTIVE, l: 'Aktif' }, { v: 'todo,not_started', l: 'To do' }, { v: 'in_progress', l: 'Dikerjakan' }, { v: 'in_review', l: 'Direview' }, { v: 'revision', l: 'Revisi' }, { v: 'completed', l: 'Selesai' },
];
export function TaskList({ me, go }: { me: Me; go: Go }) {
  const mgr = me.role !== 'member';
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [status, setStatus] = useState(ACTIVE);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<TaskSummary[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);

  const load = (offset: number) => {
    const my = ++seq.current; setLoading(true); setErr(null);
    ipc.api<{ items: TaskSummary[]; has_more: boolean }>('GET', `/api/desktop/tasks?${q({ scope, status, q: search.trim() || undefined, limit: 20, offset })}`)
      .then((r) => { if (my !== seq.current) return; setItems((cur) => (offset ? [...cur, ...r.items] : r.items)); setMore(r.has_more); })
      .catch((e) => { if (my === seq.current) setErr(errMsg(e)); })
      .finally(() => { if (my === seq.current) setLoading(false); });
  };
  useEffect(() => { const t = setTimeout(() => load(0), search ? 300 : 0); return () => clearTimeout(t); }, [scope, status, search]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full flex-col">
      <Header title={mgr && scope === 'all' ? 'Semua Tugas' : 'Tugas Saya'} sub={loading && !items.length ? undefined : `${items.length}${more ? '+' : ''} tugas${status === ACTIVE ? ' aktif' : ''}`} />
      <div className="scroll min-h-0 flex-1 rounded-[28px] bg-surface p-5 md:p-7">
        <div className="space-y-3">
          {mgr && <div role="tablist" className="flex flex-wrap gap-2.5">{(['mine', 'all'] as const).map((s) => (
            <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s)} className="pill">{s === 'mine' ? 'Tugas saya' : 'Semua tugas'}</button>))}</div>}
          <input className="input" type="search" placeholder="Cari tugas…" aria-label="Cari tugas" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter status">{FILTERS.map((f) => (
            <button key={f.l} aria-pressed={status === f.v} onClick={() => setStatus(f.v)} className="pill !h-7 !px-3.5">{f.l}</button>))}</div>
        </div>
        <div className="mt-4 space-y-2">
          <ErrorBox msg={err} onRetry={() => load(0)} />
          <ul>{items.map((t) => <TaskRow key={t.id} t={t} onOpen={() => go('task', t.id)} />)}</ul>
          {loading && <Spinner />}
          {!loading && !err && items.length === 0 && <Empty>Tidak ada tugas.</Empty>}
          {!loading && more && <button className="btn w-full" onClick={() => load(items.length)}>Muat lagi</button>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Task detail ---------------- */
export function TaskDetailView({ id, me, onBack }: { id: string; me: Me; onBack: () => void }) {
  const d = useAsync(() => ipc.api<TaskDetail>('GET', `/api/desktop/tasks/${id}`), [id]);
  const [submitting, setSubmitting] = useState(false);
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
  const box = 'rounded-[28px] bg-surface p-5 md:p-6';
  return (
    <div className="flex h-full flex-col">
      <Header title={t?.title ?? 'Detail tugas'} onBack={onBack}
        sub={t ? `${t.project ? `${t.project.name} · ` : ''}PIC: ${t.assignees.map((a) => a.display_name).join(', ') || '—'}` : undefined}
        right={<div className="flex items-center gap-2">
          {t?.can_submit && <button className="btn btn-primary" onClick={() => setSubmitting(true)}><Icon name="upload" className="h-4 w-4" />{submitLabel}</button>}
          <button className="btn" onClick={() => ipc.openWeb(`/tasks/${id}`).catch(() => {})}>Open in Workspace<Icon name="external" className="h-4 w-4" /></button>
        </div>} />
      <div className="scroll min-h-0 flex-1 space-y-4 pr-1">
        {d.loading && !t && <Spinner />}
        <ErrorBox msg={d.error ?? err} onRetry={d.error ? d.reload : undefined} /><Info msg={msg} />
        {t && (<>
          <section className={`${box} space-y-4`}>
            <div className="flex flex-wrap items-center gap-2.5"><StatusBadge s={t.status} /><PriorityBadge p={t.priority} />
              <span className={`text-xs ${t.overdue ? 'font-semibold text-bad' : 'text-muted'}`}>{t.overdue ? 'Terlambat · ' : 'Deadline: '}{fmtDate(t.due_at)}</span></div>
            <div className="px-1 sm:px-4"><TaskStepper status={t.status} /></div>
            {t.description && <p className="whitespace-pre-wrap text-sm leading-6 text-ink">{t.description}</p>}
          </section>

          {t.latest_review && (
            <div className={`rounded-2xl border p-4 ${t.latest_review.decision === 'revision_requested' ? 'border-warn bg-warn-soft' : 'border-ok bg-ok-soft'}`}>
              <p className="text-xs font-semibold text-ink">{t.latest_review.decision === 'approved' ? '✓ Disetujui' : '↻ Revisi diminta'} oleh {t.latest_review.reviewer_name} · {fmtDate(t.latest_review.reviewed_at)}</p>
              {t.latest_review.feedback && <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{t.latest_review.feedback}</p>}
            </div>)}

          {t.allowed_status.length > 0 && (<section aria-label="Ubah status" className={`${box} space-y-3`}><h3 className="section-head">Ubah status</h3>
            <div className="flex flex-wrap gap-2">{t.allowed_status.map((s) => <button key={s} className={`btn btn-sm ${s === 'cancelled' ? '!text-bad' : ''}`} disabled={busy} onClick={() => (s === 'cancelled' ? setConfirm(s) : act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/status`, { to: s }), `Status menjadi ${STATUS_LABEL[s]}.`))}>→ {STATUS_LABEL[s]}</button>)}</div>
            {confirm && <Confirm text="Batalkan task ini?" onNo={() => setConfirm(null)} onYes={() => { setConfirm(null); act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/status`, { to: confirm }), 'Task dibatalkan.'); }} />}</section>)}

          {t.checklist.length > 0 && (<section aria-label="Checklist" className={`${box} space-y-2`}><h3 className="section-head mb-3">Checklist ({t.checklist.filter((c) => c.done).length}/{t.checklist.length})</h3>
            {t.checklist.map((c) => (<label key={c.id} className="flex items-center gap-3 rounded-xl bg-sunken px-3 py-2.5 text-sm"><input type="checkbox" className="h-4 w-4" checked={c.done} disabled={busy}
              onChange={(e) => act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/checklist/${c.id}`, { done: e.target.checked }), 'Checklist diperbarui.')} /><span className={c.done ? 'text-muted line-through' : 'text-ink'}>{c.title}</span></label>))}</section>)}

          {t.references.length > 0 && <section className={`${box} space-y-2`}><h3 className="section-head mb-3">Referensi</h3>{t.references.map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-2xl bg-sunken p-3"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted"><Icon name="file" className="h-5 w-5" /></span>
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{a.file_name ?? a.external_url}</p><p className="text-xs text-muted">{fmtSize(a.file_size)}</p></div></div>))}</section>}

          {t.latest_submission && (<section className={`${box} space-y-2`}><h3 className="section-head">Submission #{t.latest_submission.number} · {t.latest_submission.submitted_by_name} · {fmtDate(t.latest_submission.submitted_at)}</h3>
            {t.latest_submission.message && <p className="whitespace-pre-wrap text-sm text-ink">{t.latest_submission.message}</p>}
            {t.latest_submission.attachments.map((a) => (
              <div key={a.id} className="flex items-center gap-3 rounded-2xl bg-sunken p-3"><span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted"><Icon name="file" className="h-5 w-5" /></span>
                <div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{a.file_name ?? a.external_url}</p><p className="truncate text-xs text-muted">{a.text_preview ?? fmtSize(a.file_size)}</p></div></div>))}</section>)}

          {t.can_review && t.latest_submission && t.status === 'in_review' && (<section className={`${box} space-y-3`}><h3 className="section-head">Review submission #{t.latest_submission.number}</h3>
            <label className="sr-only" htmlFor="fb">Feedback</label><textarea id="fb" className="input" rows={2} placeholder="Feedback (wajib untuk revisi)" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
            <div className="flex gap-2"><button className="btn btn-primary flex-1" disabled={busy} onClick={() => act(() => ipc.api('POST', `/api/desktop/tasks/${id}/review`, { submission_id: t.latest_submission!.id, decision: 'approved', feedback }), 'Submission disetujui.')}>✓ Setujui</button>
              <button className="btn flex-1" disabled={busy || !feedback.trim()} onClick={() => act(() => ipc.api('POST', `/api/desktop/tasks/${id}/review`, { submission_id: t.latest_submission!.id, decision: 'revision_requested', feedback }), 'Revisi diminta.')}>↻ Minta revisi</button></div></section>)}

          <section className={`${box} space-y-3`} aria-label="Komentar"><h3 className="section-head">Komentar ({t.comments.length})</h3>
            {t.comments.slice(-5).map((c) => <div key={c.id} className="rounded-2xl bg-sunken p-3"><p className="text-[11px] text-muted"><span className="font-semibold text-ink">{c.author}</span> · {fmtDate(c.created_at)}</p><p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{c.body}</p></div>)}
            <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!comment.trim()) return; const b = comment.trim(); act(async () => { await ipc.api('POST', `/api/desktop/tasks/${id}/comments`, { body: b }); setComment(''); }, 'Komentar terkirim.'); }}>
              <input className="input" aria-label="Komentar baru" placeholder="Tulis komentar…" value={comment} onChange={(e) => setComment(e.target.value)} /><button className="btn btn-primary" disabled={busy || !comment.trim()}>Kirim</button></form></section>
        </>)}
      </div>
    </div>
  );
}

/* ---------------- Create task ---------------- */
export function CreateTask({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const meta = useAsync(() => ipc.api<{ members: { user_id: string; display_name: string; email: string }[]; projects: { id: string; name: string }[] }>('GET', '/api/desktop/meta'), []);
  const [title, setTitle] = useState(''); const [desc, setDesc] = useState(''); const [prio, setPrio] = useState<Priority>('medium');
  const [due, setDue] = useState(''); const [project, setProject] = useState(''); const [assignees, setAssignees] = useState<string[]>([]); const [checklist, setChecklist] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();

  const submit = (e: FormEvent) => { e.preventDefault(); setErr(null);
    if (!title.trim()) return setErr('Judul wajib diisi.');
    run(async () => { try {
      const r = await ipc.api<{ id: string }>('POST', '/api/desktop/tasks', {
        title: title.trim(), description: desc.trim() || undefined, priority: prio, due_at: due ? new Date(due).toISOString() : undefined,
        project_id: project || undefined, assignee_ids: assignees, checklist: checklist.split('\n').map((s) => s.trim()).filter(Boolean) });
      onCreated(r.id);
    } catch (x) { setErr(errMsg(x)); } });
  };
  return (
    <div className="flex h-full flex-col"><Header title="Buat tugas" onBack={onBack} />
      <form onSubmit={submit} className="scroll min-h-0 flex-1 space-y-4 pr-1">
        <ErrorBox msg={err ?? meta.error} />
        <section className="space-y-4 rounded-[28px] bg-surface p-5 md:p-6">
          <Field label="Judul *" id="t"><input id="t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus /></Field>
          <Field label="Deskripsi" id="d"><textarea id="d" className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prioritas" id="p"><select id="p" className="input" value={prio} onChange={(e) => setPrio(e.target.value as Priority)}><option value="low">Rendah</option><option value="medium">Sedang</option><option value="high">Tinggi</option><option value="urgent">Mendesak</option></select></Field>
            <Field label="Deadline" id="dd"><input id="dd" type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          </div>
          <Field label="Project" id="pr"><select id="pr" className="input" value={project} onChange={(e) => setProject(e.target.value)}><option value="">Tanpa project</option>{meta.data?.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        </section>
        <section className="rounded-[28px] bg-surface p-5 md:p-6"><fieldset><legend className="label">Assignee / PIC</legend>
          {meta.loading ? <Spinner /> : meta.data?.members.length ? <div className="space-y-2">{meta.data.members.map((m) => (
            <label key={m.user_id} className="flex items-center gap-3 rounded-xl bg-sunken px-3 py-2.5 text-sm"><input type="checkbox" className="h-4 w-4" checked={assignees.includes(m.user_id)} onChange={(e) => setAssignees((a) => (e.target.checked ? [...a, m.user_id] : a.filter((x) => x !== m.user_id)))} /><span className="font-medium text-ink">{m.display_name}</span> <span className="text-xs text-muted">{m.email}</span></label>))}</div>
            : <p className="text-sm text-muted">Belum ada Member aktif.</p>}</fieldset></section>
        <section className="rounded-[28px] bg-surface p-5 md:p-6"><Field label="Checklist (satu item per baris)" id="c"><textarea id="c" className="input" rows={3} value={checklist} onChange={(e) => setChecklist(e.target.value)} /></Field></section>
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan task'}</button>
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
            <p className="text-xs text-muted">Maks. 10 MB · pdf, gambar, txt, md, docx, xlsx, pptx. Google Drive belum tersedia di desktop.</p>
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
