import { useState } from 'react';
import { ipc, errMsg } from '../lib/ipc';
import { DAY3, historyApi, jam, shortDate, type RangeKey } from '../lib/history';
import { Empty, ErrorBox, Header, Skeleton, useAsync } from '../ui';
import { RangeBar, useRange } from '../components/RangeBar';

// Insights — design sheet "Insights — Desktop". Same figures as the web Insights page (server-side `lib/waktu`):
// average focus counts only days that have focus; frequency = sessions · active days; references are personal averages per stage.
// Descriptive only: no targets, ranking or comparison. Export opens the web's own CSV route in the browser (minggu / bulan).
const TABS: [RangeKey, string][] = [['week', 'Minggu ini'], ['month', 'Bulan ini']];
const BAR = 150;

export function InsightsScreen() {
  const r = useRange('week');
  const h = useAsync(() => historyApi.get(r.from, r.to), [r.from, r.to]);
  const [err, setErr] = useState<string | null>(null);
  const d = h.data;
  const maks = Math.max(1, ...(d?.days ?? []).map((x) => x.focus + x.rest));
  const maksTahap = Math.max(1, ...(d?.stages ?? []).map((x) => x.avg_focus));
  const padat = (d?.days.length ?? 0) > 10;
  const exportWeb = () => ipc.openWeb(`/insights/export?r=${r.key === 'month' ? 'bulan' : 'minggu'}`).catch((e) => setErr(errMsg(e)));
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto pr-1">
      <Header title="Insights" sub="Pola kerja dan referensi historis"
        right={<span className="flex items-center gap-3"><RangeBar r={r} tabs={TABS} /><button className="btn" onClick={exportWeb}>Ekspor (web)</button></span>} />
      <ErrorBox msg={err ?? h.error} onRetry={h.error ? h.reload : undefined} />
      {h.loading ? <Skeleton /> : d && (
        <div className="grid gap-4 pb-2 min-[1100px]:grid-cols-[minmax(0,1fr)_340px]">
          <section className="card" aria-labelledby="ins-pola">
            <h2 id="ins-pola" className="text-base font-semibold text-ink">Work Patterns</h2>
            <p className="mt-1 text-xs text-muted">Fokus (hijau) dan istirahat (pasir) · {d.label}</p>
            {!d.stats.total_focus && !d.stats.total_rest ? <p className="mt-6 rounded-2xl bg-sunken py-10 text-center text-sm text-muted">Belum ada waktu tercatat pada rentang ini.</p> : (
              <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,1fr)_190px]">
                <div className="overflow-x-auto pb-1">
                  <div className={`flex items-end ${padat ? 'gap-1.5' : 'gap-3'}`} style={{ minWidth: padat ? d.days.length * 22 : undefined }} role="img"
                    aria-label={`Fokus per hari: ${d.days.map((x) => `${shortDate(x.date)} ${jam(x.focus)}`).join(', ')}`}>
                    {d.days.map((x, i) => {
                      const total = x.focus + x.rest; const t = total ? Math.max(14, Math.round((total / maks) * BAR)) : 8;
                      const ti = total ? Math.round((x.rest / total) * t) : 0; const last = i === d.days.length - 1;
                      return (
                        <div key={x.date} className="flex min-w-0 flex-1 flex-col items-center justify-end" title={`${shortDate(x.date)} · fokus ${jam(x.focus)} · istirahat ${jam(x.rest)}`}>
                          {!padat && <span className="mb-1.5 h-4 whitespace-nowrap text-[11px] text-muted">{x.focus ? jam(x.focus) : ''}</span>}
                          <div className="flex w-full max-w-[52px] flex-col overflow-hidden rounded-xl" style={{ height: t }}>
                            {ti > 0 && <span className="bg-warn-soft" style={{ height: ti }} />}
                            <span className={`flex-1 ${last ? 'bg-primary-deep' : x.focus ? 'bg-primary/30' : 'bg-line'}`} />
                          </div>
                          <span className={`mt-2 text-[11px] ${last ? 'font-semibold text-ink' : 'text-muted'}`}>{padat ? x.date.slice(8) : last ? 'Hari ini' : DAY3[new Date(`${x.date}T00:00:00Z`).getUTCDay()]}</span>
                        </div>);
                    })}
                  </div>
                </div>
                <dl className="space-y-4 self-center text-sm">
                  <div><dt className="text-xs text-muted">Rata-rata fokus per hari</dt><dd className="mt-1 text-2xl font-semibold text-ink">{jam(d.stats.avg_focus_per_active_day)}</dd></div>
                  <div className="border-t border-line pt-4"><dt className="text-xs text-muted">Frekuensi sesi</dt><dd className="mt-1 text-xl font-semibold text-ink">{d.stats.sessions} sesi · {d.stats.active_days} hari</dd></div>
                  <div className="border-t border-line pt-4"><dt className="text-xs text-muted">Total istirahat</dt><dd className="mt-1 text-xl font-semibold text-ink">{jam(d.stats.total_rest)}</dd></div>
                </dl>
              </div>)}
          </section>
          <section className="card" aria-labelledby="ins-ref">
            <h2 id="ins-ref" className="text-base font-semibold text-ink">Historical References</h2>
            <p className="mt-1 text-xs text-muted">Rata-rata fokus per tugas di tiap tahap · {d.label}</p>
            {!d.stages.length ? <p className="mt-5 text-sm text-muted">Belum ada data tahap. Tahap diambil dari judul tugas sebelum tanda “—”, mis. “Modeling — Coconut Tree”.</p> : (
              <ul className="mt-4 space-y-4">
                {d.stages.map((s) => (
                  <li key={s.stage}>
                    <div className="flex items-baseline justify-between gap-3 text-sm"><span className="font-medium text-ink">{s.stage}</span><span className="text-xs text-muted">{s.tasks} data <b className="ml-1.5 text-sm text-ink">{jam(s.avg_focus)}</b></span></div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-line" aria-hidden><div className="h-full rounded-full bg-primary/40" style={{ width: `${Math.max(4, Math.round((s.avg_focus / maksTahap) * 100))}%` }} /></div>
                  </li>))}
              </ul>)}
            <p className="mt-5 text-xs text-muted">Referensi, bukan target.</p>
          </section>
          {d.rows.length === 0 && <div className="min-[1100px]:col-span-2"><Empty>Belum ada sesi.</Empty></div>}
        </div>)}
    </div>
  );
}
