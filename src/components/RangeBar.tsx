import { useMemo, useState } from 'react';
import { rangeFor, validKey, wibKey, type RangeKey } from '../lib/history';

/** Range tabs of the Calm sheets: Hari ini / Minggu ini / Bulan ini / Rentang… (WIB, same boundaries as the web). */
export function useRange(initial: RangeKey = 'week') {
  const [key, setKey] = useState<RangeKey>(initial);
  const [cFrom, setCFrom] = useState(() => rangeFor('week').from);
  const [cTo, setCTo] = useState(() => wibKey(Date.now()));
  const { from, to, problem } = useMemo(() => {
    if (key !== 'custom') return { ...rangeFor(key), problem: null as string | null };
    if (!validKey(cFrom) || !validKey(cTo)) return { from: cFrom, to: cTo, problem: 'Isi tanggal awal dan akhir.' };
    if (cFrom > cTo) return { from: cFrom, to: cTo, problem: 'Tanggal awal harus sebelum tanggal akhir.' };
    if (Date.parse(`${cTo}T00:00:00Z`) - Date.parse(`${cFrom}T00:00:00Z`) > 365 * 86400000) return { from: cFrom, to: cTo, problem: 'Rentang maksimal 366 hari.' };
    return { from: cFrom, to: cTo, problem: null };
  }, [key, cFrom, cTo]);
  return { key, setKey, from, to, problem, cFrom, cTo, setCFrom, setCTo };
}
export type RangeState = ReturnType<typeof useRange>;

const TABS: [RangeKey, string][] = [['today', 'Hari ini'], ['week', 'Minggu ini'], ['month', 'Bulan ini'], ['custom', 'Rentang…']];

export function RangeBar({ r, tabs = TABS }: { r: RangeState; tabs?: [RangeKey, string][] }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label="Rentang waktu" className="seg">
        {tabs.map(([k, l]) => <button key={k} type="button" aria-pressed={r.key === k} onClick={() => r.setKey(k)}>{l}</button>)}
      </div>
      {r.key === 'custom' && (
        <span className="flex items-center gap-2 text-sm text-muted">
          <input type="date" aria-label="Dari tanggal" className="input !w-auto" value={r.cFrom} max={r.cTo} onChange={(e) => r.setCFrom(e.target.value)} />–
          <input type="date" aria-label="Sampai tanggal" className="input !w-auto" value={r.cTo} min={r.cFrom} onChange={(e) => r.setCTo(e.target.value)} />
        </span>
      )}
    </div>
  );
}
