import { useEffect, useState, type FormEvent } from 'react';
import { errMsg, type Priority, type TaskDetail } from '../lib/ipc';
import { api, type Meta } from '../island/model';
import { Confirm, ErrorBox, Field, Info, PRIORITY_LABEL, useBusy } from '../ui';
import Icon from '../components/Icon';

const WIB_MS = 7 * 3600 * 1000;
const PRIOS: Priority[] = ['low', 'medium', 'high', 'urgent'];
/** ISO -> "YYYY-MM-DDTHH:mm" in WIB for <input type=datetime-local>. */
const isoToInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + WIB_MS).toISOString().slice(0, 16) : '');
/** The field says WIB: read the typed time as UTC+7 whatever this computer's zone is. */
const inputToIso = (v: string) => { const d = new Date(`${v.length === 16 ? `${v}:00` : v}+07:00`); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

/** Leader/Management task management for the panel: edit, PIC, checklist items, archive, delete.
 *  Same endpoints and bodies as the island (island/model.ts); authorization is enforced by the server, this card only hides the controls. */
export function ManageCard({ task, onChanged, onGone }: { task: TaskDetail; onChanged: () => void; onGone: () => void }) {
  const [open, setOpen] = useState(false);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [title, setTitle] = useState(task.title); const [desc, setDesc] = useState(task.description ?? '');
  const [prio, setPrio] = useState<Priority>(task.priority); const [due, setDue] = useState(isoToInput(task.due_at));
  const [project, setProject] = useState(task.project?.id ?? ''); const [pics, setPics] = useState<string[]>(task.assignees.map((a) => a.user_id));
  const [newItem, setNewItem] = useState(''); const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'archive' | null>(null);
  const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const { busy, run } = useBusy();

  useEffect(() => { if (open && !meta) api.meta().then(setMeta).catch((e) => setErr(errMsg(e))); }, [open, meta]);

  const act = (fn: () => Promise<unknown>, ok: string, after?: () => void) => run(async () => {
    setErr(null); setMsg(null);
    try { await fn(); setMsg(ok); (after ?? onChanged)(); } catch (e) { setErr(errMsg(e)); }
  });

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setErr('Judul wajib diisi.');
    let dueIso: string | null = null;
    if (due) { dueIso = inputToIso(due); if (!dueIso) return setErr('Format deadline tidak valid.'); }
    void run(async () => {
      setErr(null); setMsg(null);
      try {
        const r1 = await api.updateTask(task.id, { title: title.trim(), description: desc.trim() || null, priority: prio, due_at: dueIso, project_id: project || null });
        let warn = r1.sheet_warning ?? null;
        const before = task.assignees.map((a) => a.user_id).sort().join(',');
        if ([...pics].sort().join(',') !== before) { const r2 = await api.setAssignees(task.id, pics); warn = warn ?? r2.sheet_warning ?? null; }
        setMsg(warn ? `Perubahan tersimpan, tetapi Spreadsheet belum diperbarui: ${warn}` : 'Perubahan disimpan.');
        setOpen(false); onChanged();
      } catch (x) { setErr(`${errMsg(x)} — perubahan mungkin baru tersimpan sebagian. Muat ulang untuk melihat kondisi terbaru.`); }
    });
  };

  return (
    <section className="card space-y-3" aria-label="Kelola tugas">
      <h2 className="text-[15px] font-semibold text-ink">Kelola</h2>
      <ErrorBox msg={err} /><Info msg={msg} />
      {confirm === 'delete' && <Confirm text="Hapus tugas ini secara permanen?" yesLabel="Hapus" onNo={() => setConfirm(null)} onYes={() => { setConfirm(null); void act(() => api.deleteTask(task.id), 'Tugas dihapus.', onGone); }} />}
      {confirm === 'archive' && <Confirm text="Arsipkan tugas ini?" yesLabel="Arsipkan" onNo={() => setConfirm(null)} onYes={() => { setConfirm(null); void act(() => api.archive(task.id, true), 'Tugas diarsipkan.', onGone); }} />}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-sm" disabled={busy} onClick={() => setOpen((o) => !o)} aria-expanded={open}>✎ Edit tugas</button>
        <button className="btn btn-sm" disabled={busy} onClick={() => setConfirm('archive')}>Arsipkan</button>
        <button className="btn btn-sm text-bad" disabled={busy} onClick={() => setConfirm('delete')}>Hapus</button>
      </div>

      {open && (
        <form onSubmit={save} className="space-y-3 border-t border-line pt-3">
          <Field label="Judul *" id="mt-title"><input id="mt-title" className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Deskripsi" id="mt-desc"><textarea id="mt-desc" className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
          <div><span className="label" id="mt-prio">Prioritas</span>
            <div role="group" aria-labelledby="mt-prio" className="seg">{PRIOS.map((p) => <button key={p} type="button" aria-pressed={prio === p} onClick={() => setPrio(p)}>{PRIORITY_LABEL[p]}</button>)}</div></div>
          <Field label="Deadline (WIB)" id="mt-due"><input id="mt-due" type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
          <Field label="Project" id="mt-prj"><select id="mt-prj" className="input" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">Tanpa project</option>
            {(meta?.projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            {task.project && !(meta?.projects ?? []).some((p) => p.id === task.project!.id) && <option value={task.project.id}>{task.project.name}</option>}
          </select></Field>
          <div><span className="label" id="mt-pic">PIC · pilih satu atau lebih</span>
            <div role="group" aria-labelledby="mt-pic" className="flex flex-wrap gap-2">
              {(meta?.members ?? task.assignees.map((a) => ({ user_id: a.user_id, display_name: a.display_name, email: '' }))).map((m) => {
                const on = pics.includes(m.user_id);
                return <button key={m.user_id} type="button" className="chip-pick" aria-pressed={on} title={m.email}
                  onClick={() => setPics((a) => (on ? a.filter((x) => x !== m.user_id) : [...a, m.user_id]))}>{on && <Icon name="check" className="h-3.5 w-3.5" />}{m.display_name.split(/\s+/)[0]}</button>;
              })}</div></div>
          <div className="flex gap-2"><button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan perubahan'}</button><button type="button" className="btn btn-sm" disabled={busy} onClick={() => setOpen(false)}>Batal</button></div>
        </form>)}

      <div className="border-t border-line pt-3">
        <p className="label">Item checklist</p>
        <ul>{task.checklist.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-1.5 text-sm">
            {renaming?.id === c.id ? (
              <form className="flex flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); const t = renaming.title.trim(); if (!t) return; void act(() => api.renameItem(task.id, c.id, t), 'Item diubah.', () => { setRenaming(null); onChanged(); }); }}>
                <input className="input" aria-label="Nama item" autoFocus value={renaming.title} onChange={(e) => setRenaming({ id: c.id, title: e.target.value })} />
                <button className="btn btn-sm btn-primary" disabled={busy}>Simpan</button><button type="button" className="btn btn-sm" onClick={() => setRenaming(null)}>Batal</button>
              </form>) : (<>
              <span className="min-w-0 flex-1 truncate text-ink">{c.title}</span>
              <button className="btn btn-sm" disabled={busy} onClick={() => setRenaming({ id: c.id, title: c.title })}>Ubah</button>
              <button className="btn btn-sm text-bad" disabled={busy} aria-label={`Hapus item ${c.title}`} onClick={() => act(() => api.deleteItem(task.id, c.id), 'Item dihapus.')}>Hapus</button></>)}
          </li>))}</ul>
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = newItem.trim(); if (!t) return; void act(async () => { await api.addItem(task.id, t); setNewItem(''); }, 'Item ditambahkan.'); }}>
          <input className="input" aria-label="Item checklist baru" placeholder="Tambah item…" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
          {newItem.trim() && <button className="btn btn-primary btn-sm" disabled={busy}>Tambah</button>}
        </form>
      </div>
    </section>
  );
}
