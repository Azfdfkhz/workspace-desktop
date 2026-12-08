import { useMemo, useState } from 'react';
import { errMsg } from '../lib/ipc';
import { historyApi, jam, shortDate, type HRow } from '../lib/history';
import { Empty, ErrorBox, Header, Info, Skeleton, useAsync, useBusy } from '../ui';
import { RangeBar, useRange } from '../components/RangeBar';

// Time Spreadsheet — design sheet "Time Spreadsheet — Desktop". One row per (day, task) = the web's `barisRiwayat`.
// Columns: Tanggal, Tugas, Proyek, Tahap, Fokus, Istirahat, Total. Search, date range, sort, group by Tugas/Proyek/Tahap.
// Export: "Salin CSV" copies the web's own CSV (same columns as the web Ekspor) — no native save command exists yet.
type Sort = 'date_desc' | 'date_asc' | 'focus_desc' | 'title';
type Group = 'none' | 'title' | 'project' | 'stage';
const GROUPS: [Group, string][] = [['none', 'Tanpa'], ['title', 'Tugas'], ['project', 'Proyek'], ['stage', 'Tahap']];

export function TimeSpreadsheet() {
  const r = useRange('week');
  const h = useAsync(() => (r.problem ? Promise.reject(new Error(r.problem)) : historyApi.get(r.from, r.to)), [r.from, r.to, r.problem]);
  const [q, setQ] = useState(''); const [sort, setSort] = useState<Sort>('date_desc'); const [group, setGroup] = useState<Group>('title');
  const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (h.data?.rows ?? []).filter((x) => !needle || `${x.title} ${x.project ?? ''} ${x.stage ?? ''}`.toLowerCase().includes(needle));
    const cmp: Record<Sort, (a: HRow, b: HRow) => number> = {
      date_desc: (a, b) => b.last_at.localeCompare(a.last_at), date_asc: (a, b) => a.last_at.localeCompare(b.last_at),
      focus_desc: (a, b) => b.focus - a.focus, title: (a, b) => a.title.localeCompare(b.title),
    };
    return [...list].sort(cmp[sort]);
  }, [h.data, q, sort]);
  const groups = useMemo(() => {
    if (group === 'none') return [['', rows] as [string, HRow[]]];
    const m = new Map<string, HRow[]>();
    for (const x of rows) { const k = (group === 'title' ? x.title : group === 'project' ? x.project : x.stage) ?? '—'; m.set(k, [...(m.get(k) ?? []), x]); }
    return [...m.entries()];
  }, [rows, group]);
  const totalFocus = rows.reduce((a, x) => a + x.focus, 0);

  const copy = () => run(async () => {
    try {
      const { csv } = await historyApi.csv(r.from, r.to);
      await navigator.clipboard.writeText(csv.replace(/^﻿/, ''));
      setMsg('CSV disalin. Tempel ke Excel atau Google Sheets.'); setErr(null);
    } catch (e) { setErr(errMsg(e)); setMsg(null); }
  });

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto pr-1">
      <Header title="Time Spreadsheet" sub="Data waktu dalam format tabel"
        right={<button className="btn btn-primary" disabled={busy || !!r.problem} onClick={copy}>Salin CSV</button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <RangeBar r={r} />
        <input className="input !w-56" type="search" placeholder="Cari" aria-label="Cari" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-muted">Urutkan
          <select className="input !w-auto" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="date_desc">Terbaru</option><option value="date_asc">Terlama</option><option value="focus_desc">Fokus terbanyak</option><option value="title">Nama tugas</option></select></label>
        <label className="flex items-center gap-2 text-sm text-muted">Kelompokkan
          <select className="input !w-auto" value={group} onChange={(e) => setGroup(e.target.value as Group)}>{GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      <Info msg={msg} /><ErrorBox msg={err ?? h.error} onRetry={h.error ? h.reload : undefined} />
      {h.loading ? <Skeleton /> : h.data && (rows.length === 0 ? <Empty>Belum ada waktu tercatat pada rentang ini.</Empty> : (
        <div className="card overflow-x-auto !p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead><tr className="bg-sunken text-xs text-muted">
              <th className="px-4 py-2.5 font-medium">Tanggal</th><th className="px-4 py-2.5 font-medium">Tugas</th><th className="px-4 py-2.5 font-medium">Proyek</th><th className="px-4 py-2.5 font-medium">Tahap</th>
              <th className="px-4 py-2.5 text-right font-medium">Fokus</th><th className="px-4 py-2.5 text-right font-medium">Istirahat</th><th className="px-4 py-2.5 text-right font-medium">Total</th></tr></thead>
            <tbody>
              {groups.map(([name, list]) => (<GroupRows key={name || 'all'} name={name} list={list} show={group !== 'none'} />))}
            </tbody>
          </table>
        </div>))}
      {h.data && <p className="mt-3 flex-none text-xs text-muted">{rows.length} baris · Total fokus {jam(totalFocus)}{h.data.truncated ? ' · hanya 1000 sesi terbaru yang dimuat' : ''}</p>}
    </div>
  );
}

function GroupRows({ name, list, show }: { name: string; list: HRow[]; show: boolean }) {
  return (<>
    {show && <tr className="bg-sunken/60"><td colSpan={4} className="px-4 py-2 font-semibold text-ink">{name}</td><td className="px-4 py-2 text-right font-semibold tabular-nums text-ink">{jam(list.reduce((a, x) => a + x.focus, 0))}</td><td colSpan={2} /></tr>}
    {list.map((x) => (
      <tr key={`${x.date}|${x.task_id}`} className="border-b border-line/70 last:border-0">
        <td className="px-4 py-3 text-muted">{shortDate(x.date)}</td><td className="px-4 py-3 font-medium text-ink">{x.title}</td>
        <td className="px-4 py-3 text-muted">{x.project ?? '—'}</td><td className="px-4 py-3 text-muted">{x.stage ?? '—'}</td>
        <td className="px-4 py-3 text-right tabular-nums text-ink">{jam(x.focus)}</td><td className="px-4 py-3 text-right tabular-nums text-muted">{jam(x.rest)}</td>
        <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">{jam(x.focus + x.rest)}</td></tr>))}
  </>);
}
