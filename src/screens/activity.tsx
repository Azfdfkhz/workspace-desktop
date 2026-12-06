import { useCallback, useEffect, useRef, useState } from 'react';
import { errMsg, toErr, type View } from '../lib/ipc';
import { ACTIVITY_FILTERS, api, type Activity } from '../island/model';
import { Empty, ErrorBox, Header, Skeleton } from '../ui';
import Icon from '../components/Icon';
import { ago, initials } from '../lib/format';

/** Activity (website Activity page). Data comes only from GET /api/desktop/activities; nothing is generated on the desktop. */
export function ActivityScreen({ go }: { go: (v: View, id?: string) => void }) {
  const [filter, setFilter] = useState('');
  const [items, setItems] = useState<Activity[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback((reset: boolean, cursor: string | null) => {
    const my = ++seq.current; setLoading(true); setErr(null);
    api.activities(filter, reset ? null : cursor)
      .then((r) => { if (my !== seq.current) return; setItems((cur) => (reset ? r.items : [...cur, ...r.items])); setNext(r.next_cursor); })
      .catch((e) => { if (my === seq.current) setErr(toErr(e).code === 'not_found' ? 'Aktivitas belum tersedia di server workspace ini.' : errMsg(e)); })
      .finally(() => { if (my === seq.current) setLoading(false); });
  }, [filter]);
  useEffect(() => { load(true, null); }, [load]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header title="Aktivitas" sub="Riwayat kegiatan di workspace"
        right={<button className="btn" disabled={loading} onClick={() => load(true, null)}><Icon name="refresh" className="h-4 w-4" />Muat ulang</button>} />
      <div className="mb-3 flex flex-none flex-wrap gap-2" role="group" aria-label="Filter aktivitas">
        {ACTIVITY_FILTERS.map((f) => <button key={f.l} aria-pressed={filter === f.v} className="pill" onClick={() => setFilter(f.v)}>{f.l}</button>)}
      </div>
      <div className="card scroll min-h-0 flex-1 !p-3">
        <ErrorBox msg={err} onRetry={() => load(true, null)} />
        <ul aria-busy={loading}>
          {items.map((a) => {
            const who = a.actor_name ?? 'Sistem';
            return (
              <li key={a.id} className="border-t border-line first:border-t-0">
                <button disabled={!a.task} onClick={() => a.task && go('task', a.task.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors enabled:hover:bg-sunken/60">
                  <span aria-hidden className="avatar-sage h-8 w-8 text-[11px]">{initials(who)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink"><b className="font-semibold">{who}</b> {a.summary}</span>
                    {a.task && <span className="block truncate text-xs text-muted">{a.task.title}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{ago(a.created_at)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {loading && items.length === 0 && <Skeleton rows={6} />}
        {!loading && !err && items.length === 0 && <Empty>Belum ada aktivitas.</Empty>}
        {next && <button className="btn mt-2 w-full" disabled={loading} onClick={() => load(false, next)}>{loading ? 'Memuat…' : 'Muat lebih banyak'}</button>}
      </div>
    </div>
  );
}
