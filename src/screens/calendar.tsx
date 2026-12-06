import { useEffect, useMemo, useState } from 'react';
import { errMsg, type Me, type TaskSummary, type View } from '../lib/ipc';
import { api } from '../island/model';
import { ErrorBox, Header, StatusBadge } from '../ui';
import Icon from '../components/Icon';
import { colorFor, dueLabel, wibKey } from '../lib/format';

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const STATUSES = 'not_started,todo,in_progress,in_review,revision,completed';
const MAX_PAGES = 10; // GET tasks pages are <= 50; the API documents no date-range filter, so deadlines are collected page by page.

/** Calendar: task DEADLINES only (the documented list carries due_at; start dates exist only in task detail). Dates are WIB. */
export function CalendarScreen({ me, go }: { me: Me; go: (v: View, id?: string) => void }) {
  const mgr = me.role !== 'member';
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const todayKey = wibKey(Date.now());
  const [ym, setYm] = useState(() => ({ y: Number(todayKey.slice(0, 4)), m: Number(todayKey.slice(5, 7)) - 1 }));
  const [sel, setSel] = useState<string>(todayKey);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setErr(null); setTruncated(false);
      const all: TaskSummary[] = [];
      try {
        for (let page = 0; page < MAX_PAGES; page++) {
          const r = await api.tasks(scope, STATUSES, 50, page * 50);
          all.push(...r.items);
          if (!r.has_more) break;
          if (page === MAX_PAGES - 1) setTruncated(true);
        }
        if (alive) setTasks(all);
      } catch (e) { if (alive) setErr(errMsg(e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [scope]);

  const byDay = useMemo(() => {
    const m = new Map<string, TaskSummary[]>();
    for (const t of tasks) if (t.due_at) { const k = wibKey(t.due_at); m.set(k, [...(m.get(k) ?? []), t]); }
    return m;
  }, [tasks]);

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(ym.y, ym.m, 1));
    const lead = (first.getUTCDay() + 6) % 7; // Monday first
    const days = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
    const out: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= days; d++) out.push(`${ym.y}-${String(ym.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    while (out.length % 7) out.push(null);
    return out;
  }, [ym]);

  const shift = (n: number) => setYm(({ y, m }) => { const d = new Date(Date.UTC(y, m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const dayTasks = byDay.get(sel) ?? [];
  const noDue = tasks.filter((t) => !t.due_at).length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title="Kalender" sub="Deadline tugas (WIB)"
        right={<div className="flex items-center gap-2">
          {mgr && <div role="tablist" className="seg">{(['mine', 'all'] as const).map((s) => <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s)}>{s === 'mine' ? 'My Tasks' : 'Semua'}</button>)}</div>}
          <button className="btn btn-icon" aria-label="Bulan sebelumnya" onClick={() => shift(-1)}><Icon name="left" className="h-4 w-4" /></button>
          <span className="min-w-[130px] text-center text-sm font-semibold text-ink">{MONTHS[ym.m]} {ym.y}</span>
          <button className="btn btn-icon" aria-label="Bulan berikutnya" onClick={() => shift(1)}><Icon name="right" className="h-4 w-4" /></button>
          <button className="btn" onClick={() => { setYm({ y: Number(todayKey.slice(0, 4)), m: Number(todayKey.slice(5, 7)) - 1 }); setSel(todayKey); }}>Hari ini</button>
        </div>} />
      <ErrorBox msg={err} />
      {truncated && <p role="status" className="mb-2 text-xs text-warn">Menampilkan {MAX_PAGES * 50} tugas pertama; tugas lain tidak dimuat.</p>}
      <div className="grid min-h-0 flex-1 gap-4 min-[900px]:grid-cols-[minmax(0,1fr)_280px]">
        <div className="card scroll min-h-0 !p-3" aria-busy={loading}>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted">{DAYS.map((d) => <span key={d} className="py-1">{d}</span>)}</div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((k, i) => {
              if (!k) return <span key={`e${i}`} />;
              const list = byDay.get(k) ?? [];
              return (
                <button key={k} onClick={() => setSel(k)} aria-pressed={sel === k} aria-label={`${Number(k.slice(8))} ${MONTHS[ym.m]}, ${list.length} deadline`}
                  className={`flex min-h-[72px] flex-col items-start rounded-xl border p-1.5 text-left transition-colors ${sel === k ? 'border-primary bg-primary-soft' : 'border-line hover:bg-sunken/60'}`}>
                  <span className={`text-xs ${k === todayKey ? 'font-bold text-primary-dark' : 'text-ink'}`}>{Number(k.slice(8))}</span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {list.slice(0, 4).map((t) => <i key={t.id} aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: t.project ? colorFor(t.project.id) : 'rgb(var(--muted))' }} />)}
                    {list.length > 4 && <span className="text-[10px] text-muted">+{list.length - 4}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          {!loading && noDue > 0 && <p className="mt-3 text-xs text-muted">{noDue} tugas tanpa deadline tidak tampil di kalender.</p>}
        </div>
        <aside className="card scroll min-h-0 !p-4" aria-label="Tugas pada tanggal terpilih">
          <h2 className="text-[15px] font-semibold text-ink">{Number(sel.slice(8))} {MONTHS[Number(sel.slice(5, 7)) - 1]} {sel.slice(0, 4)}</h2>
          {dayTasks.length === 0 ? <p className="mt-3 text-sm text-muted">{loading ? 'Memuat…' : 'Tidak ada deadline.'}</p> : (
            <ul className="mt-2">{dayTasks.map((t) => (
              <li key={t.id} className="border-t border-line first:border-t-0">
                <button className="w-full py-3 text-left" onClick={() => go('task', t.id)}>
                  <span className="block truncate text-sm font-semibold text-ink">{t.title}</span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-muted"><StatusBadge s={t.status} />{dueLabel(t.due_at!)}</span>
                </button>
              </li>))}</ul>)}
        </aside>
      </div>
    </div>
  );
}
