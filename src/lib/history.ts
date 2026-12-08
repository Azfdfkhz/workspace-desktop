// Work History / Time Spreadsheet / Insights data layer.
// Source = `GET timer/history` (website-patch/, built on the web's own lib/waktu so numbers match the web) and
// `DELETE timer/sessions/:id`. React-free and pure helpers so they are unit-testable.
import { ipc } from './ipc';

export type HSession = { id: string; task_id: string; kind: 'focus' | 'break'; title: string; project: string | null; stage: string | null; started_at: string; ended_at: string | null; end_reason: string | null; seconds: number };
export type HDay = { date: string; focus: number; rest: number; sessions: number };
export type HRow = { date: string; task_id: string; title: string; project: string | null; stage: string | null; focus: number; rest: number; last_at: string };
export type History = {
  from: string; to: string; label: string; server_time: string; truncated: boolean;
  sessions: HSession[]; days: HDay[]; rows: HRow[];
  stats: { avg_focus_per_active_day: number; total_focus: number; total_rest: number; sessions: number; active_days: number };
  stages: { stage: string; tasks: number; avg_focus: number }[];
};

export const historyApi = {
  get: (from: string, to: string) => ipc.api<History>('GET', `/api/desktop/timer/history?from=${from}&to=${to}`),
  csv: (from: string, to: string) => ipc.api<{ filename: string; csv: string }>('GET', `/api/desktop/timer/history?from=${from}&to=${to}&format=csv`),
  remove: (id: string) => ipc.api<{ ok: boolean }>('DELETE', `/api/desktop/timer/sessions/${id}`),
};

// ---- WIB date keys (same convention as the web: lib/datetime, lib/kalender) ----
const DAY = 86_400_000;
export const wibKey = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
export const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const weekStart = (key: string) => addDays(key, -((new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7)); // Monday
export const monthStart = (key: string) => `${key.slice(0, 7)}-01`;
export const validKey = (k: string) => /^\d{4}-\d{2}-\d{2}$/.test(k) && !Number.isNaN(Date.parse(`${k}T00:00:00Z`));

export type RangeKey = 'today' | 'week' | 'month' | 'custom';
/** Range of the web tabs: week = Monday..today, month = 1st..today. */
export function rangeFor(k: Exclude<RangeKey, 'custom'>, nowMs = Date.now()): { from: string; to: string } {
  const to = wibKey(nowMs);
  return { from: k === 'today' ? to : k === 'week' ? weekStart(to) : monthStart(to), to };
}

/** "1 j 24 m" · "42 m" · "< 1 m" · "—" — identical rounding to the web's `jam()`. */
export function jam(sec: number): string {
  if (!(sec > 0)) return '—';
  const m = Math.round(sec / 60);
  if (m === 0) return '< 1 m';
  const h = Math.floor(m / 60);
  return h ? `${h} j ${String(m % 60).padStart(2, '0')} m` : `${m} m`;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
/** "2026-12-05" -> "05 Des" */
export const shortDate = (key: string) => `${key.slice(8, 10)} ${MON[Number(key.slice(5, 7)) - 1]}`;
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
/** "Jumat, 5 Des" */
export const longDate = (key: string) => { const d = new Date(`${key}T00:00:00Z`); return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
export const DAY3 = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
