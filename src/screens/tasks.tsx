import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ipc, on, errMsg, type Me, type Notif, type Priority, type Status, type TaskDetail, type TaskSummary, type View } from '../lib/ipc';
import { Empty, ErrorBox, Field, Header, Info, PriorityBadge, Spinner, StatusBadge, STATUS_LABEL, fmtDate, fmtSize, useAsync, useBusy, Confirm } from '../ui';

type Go = (view: View, id?: string) => void;
const ACTIVE = 'pending_approval,not_started,todo,in_progress,in_review,revision';
const q = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');

function TaskRow({ t, onOpen }: { t: TaskSummary; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="card w-full space-y-1 text-left hover:border-primary">
      <div className="flex items-start justify-between gap-2"><span className="line-clamp-2 font-medium">{t.title}</span><StatusBadge s={t.status} /></div>
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
        <PriorityBadge p={t.priority} />
        {t.project && <span>{t.project.name}</span>}
        <span className={t.overdue ? 'font-semibold text-bad' : ''}>{t.overdue ? '⚠ Terlambat · ' : '⏰ '}{fmtDate(t.due_at)}</span>
      </div>
      {t.assignees.length > 0 && <p className="truncate text-xs text-muted">PIC: {t.assignees.map((a) => a.display_name).join(', ')}</p>}
    </button>
  );
}

/* ---------------- Home / mini dashboard ---------------- */
export function Home({ me, go, quickCreate, onMe }: { me: Me; go: Go; quickCreate: boolean; onMe: (m: Me) => void }) {
  const tasks = useAsync(() => ipc.api<{ items: TaskSummary[] }>('GET', `/api/desktop/tasks?${q({ scope: 'mine', status: ACTIVE, limit: 5 })}`), []);
  const notifs = useAsync(() => ipc.api<{ items: Notif[] }>('GET', '/api/desktop/notifications?limit=3'), []);
  const refreshed = useRef(false);
  useEffect(() => { if (!refreshed.current) { refreshed.current = true; ipc.refreshMe().then(onMe).catch(() => {}); } }, [onMe]);
  const mgr = me.role !== 'member';
  const items = tasks.data?.items ?? [];
  const upcoming = items.find((t) => t.due_at);
  const stat = (label: string, n: number, warn = false) => (
    <div className={`card dashboard-stat ${warn && n > 0 ? 'is-warning' : ''}`}><div className="stat-number">{n}</div><div className="stat-label">{label}</div></div>
  );
  return (
    <div className="flex h-full flex-col">
      <Header title={`Ringkasan aktivitas`} />
      <div className="scroll min-h-0 flex-1 space-y-3 p-3">
        <div className="dashboard-greeting"><div><span className="eyebrow">RINGKASAN WORKSPACE</span><p className="greeting-title">Selamat datang, {me.user.display_name.split(' ')[0]} <span className="badge ml-1 text-muted">{me.role}</span></p><p className="greeting-subtitle">Berikut hal yang perlu kamu perhatikan hari ini.</p></div><div className="today-chip"><span>●</span> Hari ini</div></div>
        <div className="grid grid-cols-3 gap-3">
          {stat('Task aktif', me.stats.open)}{stat('Terlambat', me.stats.overdue, true)}{mgr ? stat('Perlu review', me.stats.in_review) : stat('Revisi', me.stats.revision)}
        </div>
        <section aria-label="My Tasks" className="space-y-2">
          <div className="flex items-center justify-between"><h2 className="font-semibold">My Tasks</h2><button className="text-xs text-primary underline" onClick={() => go('tasks')}>Lihat semua</button></div>
          {tasks.loading ? <Spinner /> : tasks.error ? <ErrorBox msg={tasks.error} onRetry={tasks.reload} /> : items.length === 0 ? <Empty>Tidak ada task aktif 🎉</Empty>
            : items.slice(0, 3).map((t) => <TaskRow key={t.id} t={t} onOpen={() => go('task', t.id)} />)}
        </section>
        {upcoming && <section aria-label="Deadline terdekat" className="card space-y-1"><h2 className="text-xs font-semibold text-muted">Upcoming Deadline</h2>
          <button className="flex w-full justify-between text-left" onClick={() => go('task', upcoming.id)}><span className="truncate">{upcoming.title}</span><span className={upcoming.overdue ? 'text-bad' : 'text-muted'}>{fmtDate(upcoming.due_at)}</span></button></section>}
        <section aria-label="Notifikasi terbaru" className="space-y-1">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Notifikasi terbaru</h2><button className="text-xs text-primary underline" onClick={() => go('notifications')}>Semua</button></div>
          {notifs.data?.items.length ? notifs.data.items.map((n) => <p key={n.id} className="truncate text-xs">{n.read_at ? '' : '● '}{n.title}</p>) : <p className="text-xs text-muted">Tidak ada notifikasi.</p>}
        </section>
      </div>
      <div className="flex gap-2 border-t border-line bg-surface p-2">
        {quickCreate && <button className="btn btn-primary flex-1" onClick={() => go('create')}>＋ Buat Task</button>}
        <button className="btn flex-1" onClick={() => go('tasks')}>My Tasks</button>
        <button className="btn flex-1" onClick={() => ipc.openWeb().catch(() => {})}>Buka Web ↗</button>
      </div>
    </div>
  );
}

/* ---------------- Task list ---------------- */
const FILTERS: { v: string; l: string }[] = [
  { v: ACTIVE, l: 'Aktif' }, { v: 'todo,not_started', l: 'To Do' }, { v: 'in_progress', l: 'In Progress' }, { v: 'in_review', l: 'In Review' }, { v: 'revision', l: 'Revisi' }, { v: 'completed', l: 'Selesai' },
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
      <Header title="Task" right={mgr ? <button className="btn btn-primary btn-sm" onClick={() => go('create')}>＋ Baru</button> : undefined} />
      <div className="space-y-2 p-3 pb-0">
        {mgr && <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl border border-line p-1">{(['mine', 'all'] as const).map((s) => (
          <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s)} className={`rounded-lg py-1 text-xs font-medium ${scope === s ? 'bg-primary text-white' : 'text-muted'}`}>{s === 'mine' ? 'Task saya' : 'Semua task'}</button>))}</div>}
        <input className="input" type="search" placeholder="Cari task…" aria-label="Cari task" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="flex gap-1 overflow-x-auto pb-1" role="group" aria-label="Filter status">{FILTERS.map((f) => (
          <button key={f.l} aria-pressed={status === f.v} onClick={() => setStatus(f.v)} className={`badge shrink-0 ${status === f.v ? 'border-primary bg-primary text-white' : ''}`}>{f.l}</button>))}</div>
      </div>
      <div className="scroll min-h-0 flex-1 space-y-2 p-3">
        <ErrorBox msg={err} onRetry={() => load(0)} />
        {items.map((t) => <TaskRow key={t.id} t={t} onOpen={() => go('task', t.id)} />)}
        {loading && <Spinner />}
        {!loading && !err && items.length === 0 && <Empty>Tidak ada task.</Empty>}
        {!loading && more && <button className="btn w-full" onClick={() => load(items.length)}>Muat lagi</button>}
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
  return (
    <div className="flex h-full flex-col">
      <Header title="Detail task" onBack={onBack} right={<button className="btn btn-sm" onClick={() => ipc.openWeb(`/tasks/${id}`).catch(() => {})}>Open in Workspace ↗</button>} />
      <div className="scroll min-h-0 flex-1 space-y-3 p-3">
        {d.loading && !t && <Spinner />}
        <ErrorBox msg={d.error ?? err} onRetry={d.error ? d.reload : undefined} /><Info msg={msg} />
        {t && (<>
          <div className="space-y-1"><h2 className="text-base font-semibold">{t.title}</h2>
            <div className="flex flex-wrap gap-1"><StatusBadge s={t.status} /><PriorityBadge p={t.priority} /></div>
            <p className={`text-xs ${t.overdue ? 'font-semibold text-bad' : 'text-muted'}`}>{t.overdue ? '⚠ Terlambat · ' : 'Deadline: '}{fmtDate(t.due_at)}{t.project ? ` · ${t.project.name}` : ''}</p>
            <p className="text-xs text-muted">PIC: {t.assignees.map((a) => a.display_name).join(', ') || '—'}</p>
            {t.description && <p className="whitespace-pre-wrap">{t.description}</p>}</div>

          {t.latest_review && (
            <div className={`card ${t.latest_review.decision === 'revision_requested' ? 'border-warn/60' : 'border-ok/60'}`}>
              <p className="text-xs font-semibold">{t.latest_review.decision === 'approved' ? '✓ Disetujui' : '↻ Revisi diminta'} oleh {t.latest_review.reviewer_name} · {fmtDate(t.latest_review.reviewed_at)}</p>
              {t.latest_review.feedback && <p className="mt-1 whitespace-pre-wrap">{t.latest_review.feedback}</p>}
            </div>)}

          {t.allowed_status.length > 0 && (<section aria-label="Ubah status" className="space-y-1"><h3 className="label">Ubah status</h3>
            <div className="flex flex-wrap gap-1">{t.allowed_status.map((s) => <button key={s} className="btn btn-sm" disabled={busy} onClick={() => (s === 'cancelled' ? setConfirm(s) : act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/status`, { to: s }), `Status menjadi ${STATUS_LABEL[s]}.`))}>→ {STATUS_LABEL[s]}</button>)}</div>
            {confirm && <Confirm text="Batalkan task ini?" onNo={() => setConfirm(null)} onYes={() => { setConfirm(null); act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/status`, { to: confirm }), 'Task dibatalkan.'); }} />}</section>)}

          {t.checklist.length > 0 && (<section aria-label="Checklist" className="space-y-1"><h3 className="label">Checklist ({t.checklist.filter((c) => c.done).length}/{t.checklist.length})</h3>
            {t.checklist.map((c) => (<label key={c.id} className="flex items-center gap-2"><input type="checkbox" checked={c.done} disabled={busy}
              onChange={(e) => act(() => ipc.api('PATCH', `/api/desktop/tasks/${id}/checklist/${c.id}`, { done: e.target.checked }), 'Checklist diperbarui.')} /><span className={c.done ? 'text-muted line-through' : ''}>{c.title}</span></label>))}</section>)}

          {t.references.length > 0 && <section className="space-y-1"><h3 className="label">Referensi</h3>{t.references.map((a) => <p key={a.id} className="truncate text-xs">📎 {a.file_name ?? a.external_url} {fmtSize(a.file_size)}</p>)}</section>}

          {t.latest_submission && (<section className="card space-y-1"><h3 className="text-xs font-semibold">Submission #{t.latest_submission.number} · {t.latest_submission.submitted_by_name} · {fmtDate(t.latest_submission.submitted_at)}</h3>
            {t.latest_submission.message && <p className="whitespace-pre-wrap">{t.latest_submission.message}</p>}
            {t.latest_submission.attachments.map((a) => <p key={a.id} className="truncate text-xs">📎 {a.file_name ?? a.external_url} {a.text_preview ? `— ${a.text_preview}` : fmtSize(a.file_size)}</p>)}</section>)}

          {t.can_submit && <button className="btn btn-primary w-full" onClick={() => setSubmitting(true)}>⬆ Submit Work</button>}

          {t.can_review && t.latest_submission && t.status === 'in_review' && (<section className="card space-y-2"><h3 className="text-xs font-semibold">Review submission #{t.latest_submission.number}</h3>
            <label className="sr-only" htmlFor="fb">Feedback</label><textarea id="fb" className="input" rows={2} placeholder="Feedback (wajib untuk revisi)" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
            <div className="flex gap-2"><button className="btn btn-primary flex-1" disabled={busy} onClick={() => act(() => ipc.api('POST', `/api/desktop/tasks/${id}/review`, { submission_id: t.latest_submission!.id, decision: 'approved', feedback }), 'Submission disetujui.')}>✓ Setujui</button>
              <button className="btn flex-1" disabled={busy || !feedback.trim()} onClick={() => act(() => ipc.api('POST', `/api/desktop/tasks/${id}/review`, { submission_id: t.latest_submission!.id, decision: 'revision_requested', feedback }), 'Revisi diminta.')}>↻ Minta revisi</button></div></section>)}

          <section className="space-y-2" aria-label="Komentar"><h3 className="label">Komentar ({t.comments.length})</h3>
            {t.comments.slice(-5).map((c) => <div key={c.id} className="rounded-xl bg-primary-light p-2"><p className="text-[11px] text-muted">{c.author} · {fmtDate(c.created_at)}</p><p className="whitespace-pre-wrap">{c.body}</p></div>)}
            <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!comment.trim()) return; const b = comment.trim(); act(async () => { await ipc.api('POST', `/api/desktop/tasks/${id}/comments`, { body: b }); setComment(''); }, 'Komentar terkirim.'); }}>
              <input className="input" aria-label="Komentar baru" placeholder="Tulis komentar…" value={comment} onChange={(e) => setComment(e.target.value)} /><button className="btn" disabled={busy || !comment.trim()}>Kirim</button></form></section>
          <span className="hidden">{me.role}</span>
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
    <div className="flex h-full flex-col"><Header title="Buat task" onBack={onBack} />
      <form onSubmit={submit} className="scroll min-h-0 flex-1 space-y-3 p-3">
        <ErrorBox msg={err ?? meta.error} />
        <Field label="Judul *" id="t"><input id="t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus /></Field>
        <Field label="Deskripsi" id="d"><textarea id="d" className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Prioritas" id="p"><select id="p" className="input" value={prio} onChange={(e) => setPrio(e.target.value as Priority)}><option value="low">Rendah</option><option value="medium">Sedang</option><option value="high">Tinggi</option><option value="urgent">Mendesak</option></select></Field>
          <Field label="Deadline" id="dd"><input id="dd" type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <Field label="Project" id="pr"><select id="pr" className="input" value={project} onChange={(e) => setProject(e.target.value)}><option value="">Tanpa project</option>{meta.data?.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <fieldset><legend className="label">Assignee / PIC</legend>
          {meta.loading ? <Spinner /> : meta.data?.members.length ? meta.data.members.map((m) => (
            <label key={m.user_id} className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={assignees.includes(m.user_id)} onChange={(e) => setAssignees((a) => (e.target.checked ? [...a, m.user_id] : a.filter((x) => x !== m.user_id)))} />{m.display_name} <span className="text-xs text-muted">{m.email}</span></label>))
            : <p className="text-xs text-muted">Belum ada Member aktif.</p>}</fieldset>
        <Field label="Checklist (satu item per baris)" id="c"><textarea id="c" className="input" rows={3} value={checklist} onChange={(e) => setChecklist(e.target.value)} /></Field>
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
    <div className="flex h-full flex-col"><Header title={`Submit: ${task.title}`} onBack={busy ? undefined : onBack} />
      <div className="scroll min-h-0 flex-1 space-y-3 p-3">
        <ErrorBox msg={err} />
        <div role="tablist" className="grid grid-cols-3 gap-1 rounded-xl border border-line p-1">{(['file', 'text', 'link'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-lg py-1 text-xs font-medium ${tab === t ? 'bg-primary text-white' : 'text-muted'}`}>{t === 'file' ? 'File' : t === 'text' ? 'Teks' : 'Tautan'}</button>))}</div>
        {tab === 'file' && (<div className="space-y-2">
          <button className="btn w-full" onClick={pick} disabled={busy}>📁 Pilih file…</button>
          <p className="text-[11px] text-muted">Maks. 10 MB · pdf, gambar, txt, md, docx, xlsx, pptx. Google Drive belum tersedia di desktop.</p>
          {files.map((f) => (<div key={f.path} className="card space-y-1"><div className="flex justify-between gap-2"><span className="truncate">{f.name}</span><span className="text-xs text-muted">{fmtSize(f.size)}</span></div>
            {f.version_id ? <p className="text-xs text-ok">✓ Terunggah</p> : busy && progress[f.path] !== undefined ? <div role="progressbar" aria-valuenow={progress[f.path]} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded bg-line"><div className="h-full rounded bg-primary" style={{ width: `${progress[f.path]}%` }} /></div> : !busy && <button className="text-xs text-bad underline" onClick={() => setFiles((c) => c.filter((x) => x.path !== f.path))}>Hapus</button>}
            {busy && progress[f.path] !== undefined && !f.version_id && <p className="text-xs text-muted">{progress[f.path]}%</p>}</div>))}</div>)}
        {tab === 'text' && <Field label="Teks hasil pekerjaan" id="tx"><textarea id="tx" className="input" rows={6} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
        {tab === 'link' && <Field label="Tautan eksternal" id="lk"><input id="lk" type="url" className="input" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} /></Field>}
        <Field label="Pesan untuk reviewer (opsional)" id="ms"><textarea id="ms" className="input" rows={2} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        <p className="text-[11px] text-muted">{files.length} file{text.trim() ? ' · teks' : ''}{link.trim() ? ' · tautan' : ''} akan dikirim.</p>
        <button className="btn btn-primary w-full" disabled={busy || !hasContent} onClick={submit}>{busy ? 'Mengirim…' : err ? 'Kirim ulang' : 'Kirim untuk review'}</button>
      </div>
    </div>
  );
}
