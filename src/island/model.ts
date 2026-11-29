// Island data layer: PRD v2 status vocabulary on top of the existing backend statuses + API calls.
import { ipc, type Priority, type Status, type TaskDetail, type TaskSummary } from '../lib/ipc';

export const ACTIVE = 'pending_approval,not_started,todo,in_progress,in_review,revision';

/** PRD section 6 internal status names. The backend keeps its own names; this is the single mapping point. */
export type PrdStatus = 'pending_approval' | 'assigned' | 'in_progress' | 'submitted' | 'in_review' | 'revision_requested' | 'completed' | 'cancelled';
export function toPrd(s: Status): PrdStatus {
  switch (s) {
    case 'not_started':
    case 'todo': return 'assigned';
    case 'revision': return 'revision_requested';
    default: return s;
  }
}

export const STATUS_TEXT: Record<Status, string> = {
  pending_approval: 'Menunggu Persetujuan', not_started: 'Ditugaskan', todo: 'Ditugaskan', in_progress: 'Sedang Dikerjakan',
  in_review: 'Menunggu Review', revision: 'Perlu Revisi', completed: 'Selesai', cancelled: 'Dibatalkan',
};
export const STATUS_MARK: Record<Status, string> = {
  pending_approval: '⏳', not_started: '○', todo: '○', in_progress: '◐', in_review: '◔', revision: '↻', completed: '✓', cancelled: '✕',
};
export const PRIORITY_TEXT: Record<Priority, string> = { low: 'Rendah', medium: 'Sedang', high: 'Tinggi', urgent: 'Mendesak' };

/** Statuses a member can start from (drag to "Sedang Dikerjakan"). The server still re-validates. */
export const isStartable = (s: Status) => s === 'not_started' || s === 'todo' || s === 'revision';

export type Activity = {
  id: string; activity_type: string; created_at: string;
  actor: { user_id: string; display_name: string } | null;
  task: { id: string; title: string } | null;
  metadata?: Record<string, unknown> | null;
};
export type ActivityPage = { items: Activity[]; next_cursor: string | null };
export type DriveFolder = { id: string; name: string };
export type Meta = { members: { user_id: string; display_name: string; email: string }[]; projects: { id: string; name: string }[] };

export const ACTIVITY_FILTERS: { v: string; l: string }[] = [
  { v: '', l: 'Semua' }, { v: 'task_created', l: 'Dibuat' }, { v: 'task_assigned', l: 'Diberikan' }, { v: 'task_started', l: 'Dimulai' },
  { v: 'file_uploaded', l: 'File' }, { v: 'result_submitted', l: 'Diajukan' }, { v: 'revision_requested', l: 'Revisi' }, { v: 'task_completed', l: 'Selesai' },
];
export const ACTIVITY_VERB: Record<string, string> = {
  task_created: 'membuat tugas', task_assigned: 'memberikan tugas', task_started: 'memulai tugas', file_uploaded: 'mengunggah file untuk',
  result_submitted: 'mengajukan hasil', revision_requested: 'meminta revisi untuk', task_completed: 'menyelesaikan tugas',
  task_proposed: 'mengajukan tugas', task_approved: 'menyetujui pengajuan', task_rejected: 'menolak pengajuan',
};

const qs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');

export const api = {
  tasks: (scope: 'mine' | 'all', status: string, limit = 50) =>
    ipc.api<{ items: TaskSummary[]; has_more: boolean }>('GET', `/api/desktop/tasks?${qs({ scope, status, limit })}`),
  detail: (id: string) => ipc.api<TaskDetail>('GET', `/api/desktop/tasks/${encodeURIComponent(id)}`),
  setStatus: (id: string, to: Status) => ipc.api<{ ok: true; status: Status }>('PATCH', `/api/desktop/tasks/${encodeURIComponent(id)}/status`, { to }),
  approval: (id: string, decision: 'approved' | 'rejected', note?: string) =>
    ipc.api('POST', `/api/desktop/tasks/${encodeURIComponent(id)}/approval`, { decision, note: note || undefined }),
  review: (id: string, submission_id: string, decision: 'approved' | 'revision_requested', feedback: string) =>
    ipc.api('POST', `/api/desktop/tasks/${encodeURIComponent(id)}/review`, { submission_id, decision, feedback: feedback || undefined }),
  submit: (body: { task_id: string; message?: string; link?: string; version_ids: string[] }) => ipc.api<{ submission_id: string }>('POST', '/api/desktop/submissions', body),
  createTask: (body: Record<string, unknown>) => ipc.api<{ id: string; status?: Status }>('POST', '/api/desktop/tasks', body),
  addReferences: (id: string, version_ids: string[]) => ipc.api('POST', `/api/desktop/tasks/${encodeURIComponent(id)}/references`, { version_ids }),
  meta: () => ipc.api<Meta>('GET', '/api/desktop/meta'),
  driveFolders: () => ipc.api<{ items: DriveFolder[] }>('GET', '/api/desktop/drive/folders'),
  createDriveFolder: (name: string) => ipc.api<DriveFolder>('POST', '/api/desktop/drive/folders', { name }),
  activities: (type: string, cursor: string | null, limit = 20) =>
    ipc.api<ActivityPage>('GET', `/api/desktop/activities?${qs({ type, cursor: cursor ?? undefined, limit })}`),
};
