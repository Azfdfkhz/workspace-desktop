// Pure logic for the island's status pills (design sheet "Dynamic Island — status tugas").
// No DOM here, so it is unit-testable (pills.test.ts). Backend notification types are matched by keyword because the
// web app owns the exact names; unknown types fall back to a generic notification pill.
import type { Notif, Status, TaskSummary } from './../lib/ipc';

export type Tone = 'green' | 'blue' | 'amber' | 'red' | 'yellow';
export type PillKind = 'deadline' | 'overdue' | 'waiting' | 'revision' | 'sent' | 'new' | 'approved' | 'leader' | 'generic' | 'idle';
export type PillSpec = {
  id: string; kind: PillKind; tone: Tone; icon: 'clock' | 'alert' | 'send' | 'refresh' | 'check' | 'clip' | 'checkCircle' | 'bell';
  title: string; caption: string;
  /** Button label + style; undefined = only the close button. */
  action?: { label: string; style: 'gray' | 'red' | 'green'; to: 'task' | 'tasks' | 'notifications' | 'review' };
  /** Optional second button (left of `action`). Only the timer's "Masih mengerjakan?" pill uses it. */
  action2?: { label: string; style: 'gray' | 'red' | 'green' };
  taskId?: string;
  /** Overdue and revision stay until dismissed; everything else returns to idle after 4 s. */
  persist: boolean;
};

export const PILL_AUTO_MS = 4000;
export const DEADLINE_SOON_MIN = 60;

/** Minutes until `iso` (negative when past); null for invalid input. */
export function minutesUntil(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.round((t - now) / 60000);
}

export function deadlineCaption(min: number): string {
  if (min <= 0) return 'Deadline sekarang';
  if (min < 60) return `Deadline ${min} menit lagi`;
  const h = Math.floor(min / 60); const m = min % 60;
  return m ? `Deadline ${h} jam ${m} menit lagi` : `Deadline ${h} jam lagi`;
}

/** "Masih mengerjakan?" — same question as the website's TimerGuard banner, shown when the user returns after a long idle spell. `at` = HH.MM (WIB) of the last activity. */
export function idlePill(at: string, id = 'idle:timer'): PillSpec {
  return { id, kind: 'idle', tone: 'yellow', icon: 'clock', title: 'Masih mengerjakan?', caption: `Tidak ada aktivitas sejak ${at}`,
    action: { label: 'Masih dikerjakan', style: 'green', to: 'task' }, action2: { label: `Jeda sejak ${at}`, style: 'gray' }, persist: true };
}

export function deadlinePill(t: { id: string; title: string; due_at: string | null }, now = Date.now()): PillSpec | null {
  const min = minutesUntil(t.due_at, now);
  if (min === null || min < 0 || min > DEADLINE_SOON_MIN) return null;
  return { id: `deadline:${t.id}:${t.due_at}`, kind: 'deadline', tone: 'yellow', icon: 'clock', title: t.title, caption: deadlineCaption(min),
    action: { label: 'Buka', style: 'gray', to: 'task' }, taskId: t.id, persist: false };
}

export function overduePill(count: number, first: { id: string; title: string } | null): PillSpec {
  return { id: `overdue:${count}`, kind: 'overdue', tone: 'red', icon: 'alert', title: `${count} task terlambat`, caption: first?.title ?? 'Buka daftar tugas',
    action: { label: 'Lihat', style: 'red', to: first ? 'task' : 'tasks' }, taskId: first?.id, persist: true };
}

export function revisionPill(first: { id: string; title: string } | null, count = 1): PillSpec {
  return { id: `revision:${first?.id ?? count}`, kind: 'revision', tone: 'red', icon: 'refresh', title: count > 1 ? `${count} tugas perlu revisi` : 'Revisi diminta', caption: first?.title ?? 'Buka daftar tugas',
    action: { label: 'Buka revisi', style: 'green', to: first ? 'task' : 'tasks' }, taskId: first?.id, persist: true };
}

export function sentPill(title: string, caption: string, taskId?: string): PillSpec {
  return { id: `sent:${Date.now()}`, kind: 'sent', tone: 'green', icon: 'check', title, caption, taskId, persist: false };
}

/** Map a backend notification onto a pill. `isLeader` decides between "Menunggu review" and "Leader • perlu direview". */
export function notifPill(n: Pick<Notif, 'id' | 'event_type' | 'title' | 'resource_id'>, isLeader: boolean): PillSpec {
  const t = n.event_type.toLowerCase();
  const taskId = n.resource_id ?? undefined;
  const has = (...k: string[]) => k.some((x) => t.includes(x));
  if (has('revision')) return { id: `n:${n.id}`, kind: 'revision', tone: 'red', icon: 'refresh', title: 'Revisi diminta', caption: n.title, action: { label: 'Buka revisi', style: 'green', to: taskId ? 'task' : 'tasks' }, taskId, persist: true };
  if (has('approved', 'completed')) return { id: `n:${n.id}`, kind: 'approved', tone: 'green', icon: 'checkCircle', title: has('proposal', 'proposed') ? 'Pengajuan disetujui' : 'Tugas disetujui', caption: n.title, taskId, persist: false };
  if (has('submitted', 'submission', 'review')) {
    return isLeader
      ? { id: `n:${n.id}`, kind: 'leader', tone: 'yellow', icon: 'send', title: 'Submission baru', caption: n.title, action: { label: 'Review', style: 'green', to: taskId ? 'task' : 'tasks' }, taskId, persist: false }
      : { id: `n:${n.id}`, kind: 'waiting', tone: 'yellow', icon: 'send', title: 'Menunggu review', caption: n.title, taskId, persist: false };
  }
  if (has('assign', 'created', 'proposed')) return { id: `n:${n.id}`, kind: 'new', tone: 'blue', icon: 'clip', title: 'Tugas baru untukmu', caption: n.title, action: { label: 'Buka', style: 'gray', to: taskId ? 'task' : 'tasks' }, taskId, persist: false };
  if (has('overdue', 'late')) return { id: `n:${n.id}`, kind: 'overdue', tone: 'red', icon: 'alert', title: 'Task terlambat', caption: n.title, action: { label: 'Lihat', style: 'red', to: taskId ? 'task' : 'tasks' }, taskId, persist: true };
  return { id: `n:${n.id}`, kind: 'generic', tone: 'blue', icon: 'bell', title: n.title, caption: 'Notifikasi baru', action: { label: 'Buka', style: 'gray', to: 'notifications' }, persist: false };
}

/** Row badge for the hover preview's Task tab — same colors/labels as the website STATUS map: Revisi (red) · Dikerjakan (green) · Direview (amber) · Selesai (ok) · others neutral. */
export function taskBadge(t: Pick<TaskSummary, 'status' | 'overdue'>): { text: string; tone: 'bad' | 'info' | 'warn' | 'ok' | '' } {
  if (t.overdue) return { text: 'Terlambat', tone: 'bad' };
  const m: Record<Status, { text: string; tone: 'bad' | 'info' | 'warn' | 'ok' | '' }> = {
    revision: { text: 'Revisi', tone: 'bad' }, in_progress: { text: 'Dikerjakan', tone: 'ok' }, in_review: { text: 'Direview', tone: 'warn' },
    not_started: { text: 'Belum mulai', tone: '' }, todo: { text: 'To do', tone: '' },
    completed: { text: 'Selesai', tone: 'ok' }, cancelled: { text: 'Dibatalkan', tone: '' },
  };
  return m[t.status];
}

/** Idle capsule texts: "3 task aktif" / "1 terlambat • 1 direview". */
export function idleText(s: { active: number; overdue: number; inReview: number; revision: number; offline: boolean }): { title: string; parts: { text: string; bad?: boolean }[] } {
  const parts: { text: string; bad?: boolean }[] = [];
  if (s.overdue > 0) parts.push({ text: `${s.overdue} terlambat`, bad: true });
  if (s.inReview > 0) parts.push({ text: `${s.inReview} direview` });
  if (s.revision > 0) parts.push({ text: `${s.revision} revisi` });
  if (s.offline) parts.push({ text: 'Offline' });
  if (parts.length === 0) parts.push({ text: s.active > 0 ? 'Semua sesuai jadwal' : 'Semua beres' });
  return { title: s.active > 0 ? `${s.active} task aktif` : 'Tidak ada task aktif', parts };
}
