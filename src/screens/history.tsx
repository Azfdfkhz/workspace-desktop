import { useMemo, useState } from 'react';
import { errMsg, type View } from '../lib/ipc';
import { historyApi, jam, longDate, shortDate, wibKey, type HRow, type HSession } from '../lib/history';
import { hm } from '../lib/timefmt';
import { Confirm, Empty, ErrorBox, Header, Skeleton, useAsync, useBusy } from '../ui';
import { RangeBar, useRange } from '../components/RangeBar';

// Work History — design sheet "Work History — Desktop". Data = website-patch `GET timer/history` (web's own rules) and
// `DELETE timer/sessions/:id` (web's "hapus sesi"). Days group by the WIB day a session STARTED, like the web.
// Not shown (no data in the web model): "Catatan" per session and the Aset grouping; "Proyek"/"Tahap" are shown as sub-text.
type Go = (view: View, id?: string) => void;

export function WorkHistory({ go }: { go: Go }) {
  const r = useRange('week');
  const h = useAsync(() => (r.problem ? Promise.reject(new Error(r.problem)) : historyApi.get(r.from, r.to)), [r.from, r.to, r.problem]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();

  const d = h.data;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (d?.rows ?? []).filter((x) => !needle || `${x.title} ${x.project ?? ''} ${x.stage ?? ''}`.toLowerCase().includes(needle));
  }, [d, q]);
  const groups = useMemo(() => {
    const m = new Map<string, HRow[]>();
    for (const x of rows) m.set(x.date, [...(m.get(x.date) ?? []), x]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);
  const selRow = rows.find((x) => `${x.date}|${x.task_id}` === sel) ?? null;
  const selSessions: HSession[] = useMemo(() => (selRow && d ? d.sessions.filter((s) => s.task_id === selRow.task_id && wibKey(Date.parse(s.started_at)) === selRow.date).sort((a, b) => a.started_at.localeCompare(b.started_at)) : []), [selRow, d]);
  const today = wibKey(Date.now());

  const remove = (id: string) => run(async () => {
    try { await historyApi.remove(id); setConfirm(null); setErr(null); h.reload(); } catch (e) { setErr(errMsg(e)); setConfirm(null); }
  });

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto pr-1">
      <Header title="Work History" sub="Riwayat pekerjaan dan sesi" />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <RangeBar r={r} />
        <input className="input !w-64" type="search" placeholder="Cari tugas atau proyek" aria-label="Cari tugas atau proyek" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorBox msg={err ?? h.error} onRetry={h.error ? h.reload : undefined} />
      {h.loading ? <Skeleton /> : d && (
        <div className="grid gap-4 pb-2 min-[901px]:grid-cols-[minmax(0,1fr)_320px]">
          <section className="card" aria-label="Riwayat">
            {d.truncated && <p role="status" className="mb-3 text-xs text-warn">Menampilkan 1000 sesi terbaru pada rentang ini.</p>}
            {groups.length === 0 ? <Empty>Belum ada waktu tercatat pada rentang ini.</Empty> : groups.map(([date, list]) => {
              const day = d.days.find((x) => x.date === date);
              return (
                <div key={date} className="mb-3 last:mb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
                    <h2 className="section-head">{date === today ? 'Hari ini' : longDate(date)} · {shortDate(date)}</h2>
                    {day && <p className="text-xs text-muted">Fokus {jam(day.focus)} · Istirahat {jam(day.rest)} · {day.sessions} sesi</p>}
                  </div>
                  <ul>
                    {list.map((x) => {
                      const k = `${x.date}|${x.task_id}`; const on = sel === k;
                      return (
                        <li key={k}>
                          <button type="button" aria-pressed={on} onClick={() => setSel(on ? null : k)}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left ${on ? 'bg-primary-soft' : 'hover:bg-sunken'}`}>
                            <span className="min-w-0"><span className="block truncate text-sm font-semibold text-ink">{x.title}</span>
                              {(x.project || x.stage) && <span className="block truncate text-xs text-muted">{[x.project, x.stage].filter(Boolean).join(' · ')}</span>}</span>
                            <span className="flex shrink-0 gap-5 text-right text-sm">
                              <span><span className="block text-[11px] text-muted">Fokus</span><b className="tabular-nums text-ink">{jam(x.focus)}</b></span>
                              <span><span className="block text-[11px] text-muted">Istirahat</span><b className="tabular-nums text-ink">{jam(x.rest)}</b></span>
                            </span>
                          </button>
                        </li>);
                    })}
                  </ul>
                </div>);
            })}
          </section>
          <aside className="card" aria-label="Detail sesi">
            <p className="section-head">Detail sesi</p>
            {!selRow ? <p className="mt-3 text-sm text-muted">Pilih satu baris untuk melihat sesinya.</p> : (<>
              <h2 className="mt-2 text-lg font-semibold text-ink">{selRow.title}</h2>
              <p className="text-xs text-muted">{longDate(selRow.date)} {selRow.date.slice(0, 4)}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-2xl bg-primary-soft p-3"><p className="text-[11px] text-primary-dark">Waktu fokus</p><p className="text-lg font-semibold text-ink">{jam(selRow.focus)}</p></div>
                <div className="rounded-2xl bg-warn-soft p-3"><p className="text-[11px] text-warn">Istirahat</p><p className="text-lg font-semibold text-ink">{jam(selRow.rest)}</p></div>
              </div>
              <ul className="mt-3 divide-y divide-line">
                {selSessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="text-xs tabular-nums text-muted">{hm(s.started_at)} – {s.ended_at ? hm(s.ended_at) : 'sekarang'}</span>
                    <span className="flex items-center gap-2"><b className="text-ink">{s.kind === 'focus' ? 'Fokus' : 'Istirahat'} {s.ended_at ? jam(s.seconds) : 'berjalan'}</b>
                      {s.ended_at && <button className="text-xs text-bad hover:underline" disabled={busy} onClick={() => setConfirm(s.id)} aria-label={`Hapus sesi ${hm(s.started_at)}`}>Hapus</button>}</span>
                  </li>))}
              </ul>
              {confirm && <div className="mt-3"><Confirm text="Hapus sesi ini? Waktunya hilang dari riwayat dan tidak bisa dikembalikan." yesLabel="Hapus" onNo={() => setConfirm(null)} onYes={() => remove(confirm)} /></div>}
              <button className="btn btn-sm mt-4" onClick={() => go('task', selRow.task_id)}>Buka tugas</button>
            </>)}
          </aside>
        </div>
      )}
    </div>
  );
}
