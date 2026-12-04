// "Tugas Saya" grouping, ported 1:1 from the web app (src/lib/tugas.ts) so both show the same tabs and the same counts.
// Dates are WIB (Asia/Jakarta, UTC+7, no DST) like the web.
import type { TaskSummary } from '../lib/ipc';

export type Tab = 'hari-ini' | 'minggu-ini' | 'nanti' | 'semua' | 'selesai';
export const TABS: { key: Tab; label: string }[] = [
  { key: 'hari-ini', label: 'Hari ini' }, { key: 'minggu-ini', label: 'Minggu ini' }, { key: 'nanti', label: 'Nanti' }, { key: 'semua', label: 'Semua aktif' }, { key: 'selesai', label: 'Selesai' },
];
export type Bagian = { judul: string; items: TaskSummary[] };
export type Ringkasan = { aktif: number; telat: number; revisi: number; review: number };

const WIB_MS = 7 * 3600 * 1000;
const wibKey = (iso: string | number) => new Date(new Date(iso).getTime() + WIB_MS).toISOString().slice(0, 10);
const todayKey = (now = Date.now()) => wibKey(now);
const hari = (key: string) => Math.floor(Date.parse(`${key}T00:00:00Z`) / 864e5);
const awalMinggu = (now: number) => { const h = hari(todayKey(now)); return h - ((h + 3) % 7); }; // Monday; 1 Jan 1970 = Thursday

const SELESAI = ['completed', 'cancelled'];
export const aktif = (t: TaskSummary) => !SELESAI.includes(t.status);
const selisih = (t: TaskSummary, now: number) => (t.due_at ? hari(wibKey(t.due_at)) - hari(todayKey(now)) : null);
const urut = (a: TaskSummary, b: TaskSummary) => (a.status === 'revision' ? 0 : 1) - (b.status === 'revision' ? 0 : 1) || (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999');

export function bagiTugas(semua: TaskSummary[], tab: Tab, now = Date.now()): Bagian[] {
  const a = semua.filter(aktif);
  if (tab === 'selesai') return [{ judul: 'Selesai', items: semua.filter((t) => !aktif(t)).sort((x, y) => (y.updated_at ?? '').localeCompare(x.updated_at ?? '')) }];
  if (tab === 'semua') return [{ judul: 'Semua tugas aktif', items: [...a].sort(urut) }];
  const m = awalMinggu(now);
  const dayOf = (t: TaskSummary) => (t.due_at ? hari(wibKey(t.due_at)) : null);
  if (tab === 'minggu-ini') return [{ judul: 'Minggu ini', items: a.filter((t) => { const d = dayOf(t); return d !== null && d >= m && d <= m + 6; }).sort(urut) }];
  if (tab === 'nanti') return [{ judul: 'Nanti', items: a.filter((t) => { const d = dayOf(t); return d === null || d > m + 6; }).sort(urut) }];
  const sekarang = a.filter((t) => t.status === 'revision' || (selisih(t, now) ?? 1) <= 0).sort(urut);
  const segera = a.filter((t) => !sekarang.includes(t) && (selisih(t, now) ?? 99) <= 3).sort(urut);
  return [{ judul: 'Perlu tindakan sekarang', items: sekarang }, { judul: 'Segera', items: segera }].filter((b) => b.items.length);
}

export function ringkas(semua: TaskSummary[], now = Date.now()): Ringkasan {
  const a = semua.filter(aktif);
  return {
    aktif: a.length,
    telat: a.filter((t) => t.due_at && new Date(t.due_at).getTime() < now).length,
    revisi: a.filter((t) => t.status === 'revision').length,
    review: a.filter((t) => t.status === 'in_review').length,
  };
}

/** `<input type="datetime-local">` has no zone: read it as WIB, exactly like the web form does. */
export function inputToIso(v: string): string | null {
  const s = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) return null;
  const d = new Date(`${s.length === 16 ? `${s}:00` : s}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO -> value for `<input type="datetime-local">` in WIB (inverse of inputToIso). */
export function isoToInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? '' : new Date(t + WIB_MS).toISOString().slice(0, 16);
}
