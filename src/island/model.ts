// Island data layer. The web app (team-workspace) is the source of truth: same statuses, same rules, same endpoints.
import { ipc, type Priority, type Status, type TaskDetail, type TaskSummary } from '../lib/ipc';

export const ACTIVE = 'not_started,todo,in_progress,in_review,revision';
export const DONE = 'completed,cancelled';

// Labels follow the web app's status names (src/components/ui.tsx there), so both apps read the same.
export const STATUS_TEXT: Record<Status, string> = {
  not_started: 'Belum mulai', todo: 'To do', in_progress: 'Dikerjakan', in_review: 'Direview', revision: 'Revisi', completed: 'Selesai', cancelled: 'Dibatalkan',
};
export const STATUS_MARK: Record<Status, string> = {
  not_started: '○', todo: '○', in_progress: '◐', in_review: '◔', revision: '↻', completed: '✓', cancelled: '✕',
};
export const PRIORITY_TEXT: Record<Priority, string> = { low: 'Rendah', medium: 'Sedang', high: 'Tinggi', urgent: 'Mendesak' };

/** Same rule as the web "Mulai" button: not started / to do / revision can be started (the server re-validates). */
export const isStartable = (s: Status) => s === 'not_started' || s === 'todo' || s === 'revision';
/** Statuses a leader/management may set by hand from the detail screen (review-driven ones go through submit/review). */
export const MANUAL_STATUS: Status[] = ['todo', 'in_progress', 'cancelled'];

export type Activity = {
  id: string; event_type: string; created_at: string; actor_name: string | null;
  task: { id: string; title: string } | null; summary: string;
};
export type ActivityPage = { items: Activity[]; next_cursor: string | null };
export type Meta = { members: { user_id: string; display_name: string; email: string }[]; projects: { id: string; name: string }[] };
export type SheetDoc = { id: string; title: string; doc_type: string };
export type SheetList = { drive_connected: boolean; items: SheetDoc[] };
export type SheetPreview =
  | { ok: true; tabs: string[]; tab: string; tables: string[]; table: string; ready: boolean; recognized: string[]; row: number | null; note: string }
  | { ok: false; error: string };
export type SheetLink = { doc_id: string; tab: string; table?: string | null };
export type WithWarning = { sheet_warning?: string | null };

/** Filter chips of the Aktivitas tab (same event groups as the web Activity page). */
export const ACTIVITY_FILTERS: { v: string; l: string }[] = [
  { v: '', l: 'Semua' }, { v: 'created', l: 'Dibuat' }, { v: 'status', l: 'Status' }, { v: 'submit', l: 'Submission' },
  { v: 'review', l: 'Review' }, { v: 'comment', l: 'Komentar' }, { v: 'edit', l: 'Diubah' },
];

const qs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
const enc = encodeURIComponent;

export const api = {
  tasks: (scope: 'mine' | 'all', status: string, limit = 50, offset = 0) =>
    ipc.api<{ items: TaskSummary[]; has_more: boolean }>('GET', `/api/desktop/tasks?${qs({ scope, status, limit, offset: offset || undefined })}`),
  detail: (id: string) => ipc.api<TaskDetail>('GET', `/api/desktop/tasks/${enc(id)}`),
  setStatus: (id: string, to: Status) => ipc.api<{ ok: true; status: Status } & WithWarning>('PATCH', `/api/desktop/tasks/${enc(id)}/status`, { to }),
  review: (id: string, submission_id: string, decision: 'approved' | 'revision_requested', feedback: string) =>
    ipc.api<WithWarning>('POST', `/api/desktop/tasks/${enc(id)}/review`, { submission_id, decision, feedback: feedback || undefined }),
  reviseOwn: (id: string) => ipc.api<WithWarning>('POST', `/api/desktop/tasks/${enc(id)}/revise`),
  submit: (body: { task_id: string; message?: string; link?: string; version_ids: string[] }) => ipc.api<{ submission_id: string } & WithWarning>('POST', '/api/desktop/submissions', body),
  comment: (id: string, body: string) => ipc.api<{ id: string }>('POST', `/api/desktop/tasks/${enc(id)}/comments`, { body }),
  toggleItem: (id: string, itemId: string, done: boolean) => ipc.api('PATCH', `/api/desktop/tasks/${enc(id)}/checklist/${enc(itemId)}`, { done }),
  updateTask: (id: string, body: Record<string, unknown>) => ipc.api<WithWarning>('PATCH', `/api/desktop/tasks/${enc(id)}`, body),
  setAssignees: (id: string, assignee_ids: string[]) => ipc.api<WithWarning>('PUT', `/api/desktop/tasks/${enc(id)}/assignees`, { assignee_ids }),
  archive: (id: string, archived: boolean) => ipc.api('POST', `/api/desktop/tasks/${enc(id)}/archive`, { archived }),
  deleteTask: (id: string) => ipc.api('DELETE', `/api/desktop/tasks/${enc(id)}`),
  addItem: (id: string, title: string) => ipc.api('POST', `/api/desktop/tasks/${enc(id)}/checklist`, { title }),
  renameItem: (id: string, itemId: string, title: string) => ipc.api('PUT', `/api/desktop/tasks/${enc(id)}/checklist/${enc(itemId)}`, { title }),
  deleteItem: (id: string, itemId: string) => ipc.api('DELETE', `/api/desktop/tasks/${enc(id)}/checklist/${enc(itemId)}`),
  createTask: (body: Record<string, unknown>) => ipc.api<{ id: string } & WithWarning>('POST', '/api/desktop/tasks', body),
  meta: () => ipc.api<Meta>('GET', '/api/desktop/meta'),
  sheets: () => ipc.api<SheetList>('GET', '/api/desktop/sheets'),
  sheetPreview: (doc: string, tab?: string, table?: string) => ipc.api<SheetPreview>('GET', `/api/desktop/sheets/preview?${qs({ doc, tab, table })}`),
  activities: (type: string, cursor: string | null, limit = 20) =>
    ipc.api<ActivityPage>('GET', `/api/desktop/activities?${qs({ type, cursor: cursor ?? undefined, limit })}`),
};
