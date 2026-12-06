// Pure helpers ported from team-workspace so both apps present the same text/colors.
//   greeting, dueLabel  ← src/lib/datetime.ts
//   initials, colorFor  ← src/lib/activity.ts
//   STEPS, stepIndex    ← src/lib/task-detail.ts
// All day/time labels are WIB (Asia/Jakarta, UTC+7, no DST), exactly like the website.

const WIB_MS = 7 * 3600 * 1000;
const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const wib = (t: number) => new Date(t + WIB_MS);
export const wibKey = (iso: string | number) => wib(new Date(iso).getTime()).toISOString().slice(0, 10);
const todayKey = (now = Date.now()) => wibKey(now);
const dayNum = (key: string) => Math.floor(Date.parse(`${key}T00:00:00Z`) / 864e5);

/** "Hari ini, 17.00" · "Besok, 10.00" · "Kemarin, 17.00" · "Rabu, 13.00" · "9 Des, 09.00" */
export function dueLabel(iso: string, now = Date.now()): string {
  const d = wib(new Date(iso).getTime());
  const time = `${String(d.getUTCHours()).padStart(2, '0')}.${String(d.getUTCMinutes()).padStart(2, '0')}`;
  const diff = dayNum(wibKey(iso)) - dayNum(todayKey(now));
  if (diff === 0) return `Hari ini, ${time}`;
  if (diff === 1) return `Besok, ${time}`;
  if (diff === -1) return `Kemarin, ${time}`;
  if (diff > 1 && diff < 7) return `${DAYS_ID[d.getUTCDay()]}, ${time}`;
  return `${d.getUTCDate()} ${MONTHS_ID[d.getUTCMonth()]!.slice(0, 3)}, ${time}`;
}
export function greeting(now = Date.now()): string {
  const h = wib(now).getUTCHours();
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
}

export const initials = (n?: string | null) => (n ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
/** Single avatar/project palette (website colorFor). The island and bubble import it too. */
export const AVATAR_COLORS = ['#4f6fe0', '#2f8f5f', '#e8863a', '#8b5cf6', '#e0527a', '#14a3b8'] as const;
const COLORS = AVATAR_COLORS;
/** Stable color per id (project / person), same palette as the website sidebar, lists and calendar. */
export function colorFor(id?: string | null): string {
  let h = 0; for (const ch of id ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

export const STEPS = ['To do', 'Dikerjakan', 'Direview', 'Selesai'] as const;
/** Position on the progress indicator. Revision goes back to "Dikerjakan". -1 = cancelled (no active step). */
export function stepIndex(status: string): number {
  switch (status) {
    case 'not_started': case 'todo': return 0;
    case 'in_progress': case 'revision': return 1;
    case 'in_review': return 2;
    case 'completed': return 3;
    default: return -1;
  }
}

/** Relative time for lists: "baru saja" · "10 mnt lalu" · "2 jam lalu" · "Kemarin" · "3 Des". */
export function ago(iso: string, now = Date.now()): string {
  const diff = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (diff < 60) return 'baru saja';
  if (diff < 3600) return `${Math.floor(diff / 60)} mnt lalu`;
  const days = dayNum(todayKey(now)) - dayNum(wibKey(iso));
  if (diff < 86400 && days === 0) return `${Math.floor(diff / 3600)} jam lalu`;
  if (days <= 1) return 'Kemarin';
  const d = wib(new Date(iso).getTime());
  return `${d.getUTCDate()} ${MONTHS_ID[d.getUTCMonth()]!.slice(0, 3)}`;
}

/** Is `iso` inside the current Monday-based week (WIB)? Used by "Selesai minggu ini". */
export function inThisWeek(iso: string, now = Date.now()): boolean {
  const today = dayNum(todayKey(now)); const n = dayNum(wibKey(iso));
  const sinceMonday = (wib(now).getUTCDay() + 6) % 7;
  return n >= today - sinceMonday && n <= today;
}
