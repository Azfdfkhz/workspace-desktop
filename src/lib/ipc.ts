import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export type Status = 'not_started' | 'todo' | 'in_progress' | 'in_review' | 'revision' | 'completed' | 'cancelled';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type Role = 'leader' | 'management' | 'member';
export type Phase = 'setup' | 'locked' | 'login' | 'ready';
export type Me = {
  user: { id: string; email: string; display_name: string }; workspace: { id: string; name: string }; role: Role;
  stats: { open: number; overdue: number; in_review: number; revision: number; unread: number };
};
export type TaskSummary = {
  id: string; title: string; status: Status; priority: Priority; due_at: string | null; overdue: boolean;
  project: { id: string; name: string } | null; assignees: { user_id: string; display_name: string }[];
  /** Checklist progress (null when the task has no checklist). */
  progress?: { done: number; total: number } | null;
  updated_at?: string | null;
};
export type Attachment = {
  id: string; source_type: 'supabase' | 'google_drive' | 'external_link' | 'text'; file_name: string | null; mime_type: string | null;
  file_size: number | null; external_url: string | null; text_preview: string | null;
};
export type TaskDetail = TaskSummary & {
  description: string | null; start_at: string | null; created_at: string;
  checklist: { id: string; title: string; done: boolean }[]; references: Attachment[];
  comments: { id: string; author: string; body: string; created_at: string }[];
  latest_submission: { id: string; number: number; message: string | null; submitted_at: string; submitted_by_name: string; attachments: Attachment[] } | null;
  latest_review: { decision: 'approved' | 'revision_requested'; feedback: string | null; reviewed_at: string; reviewer_name: string } | null;
  allowed_status: Status[]; can_submit: boolean; can_review: boolean;
  /** Leader re-opens a result they submitted themselves (completed -> revision). */
  can_revise_own?: boolean;
};
export type Notif = { id: string; event_type: string; title: string; resource_type: string | null; resource_id: string | null; read_at: string | null; created_at: string };
export type ShortcutCfg = { key: string; enabled: boolean };
export type IslandSettings = {
  behavior: 'auto' | 'compact'; show_clock: boolean; show_task_indicator: boolean; show_notification_count: boolean;
  animation_enabled: boolean; expand_on_hover: boolean; clock_24h: boolean;
  display_mode: 'island' | 'bubble'; always_on_top: boolean; auto_collapse: boolean; auto_collapse_delay: number;
  opacity: number; expanded_width: number; expanded_height: number;
  stealth: boolean;
};
export type WindowSettings = { position: { x: number; y: number } | null; size: { width: number; height: number } | null; snap_enabled: boolean; last_monitor: string | null };
export type PendingDrop = { files?: { path: string; name: string; size: number }[]; link?: string | null } | null;
export type Settings = {
  server_url: string | null; theme: 'system' | 'light' | 'dark'; bubble_pos: { x: number; y: number } | null; bubble_visible: boolean;
  start_expanded: boolean; notif_show_detail: boolean;
  shortcuts: { toggle: ShortcutCfg; quick_create: ShortcutCfg; lock: ShortcutCfg; open_app: ShortcutCfg; close_floating: ShortcutCfg };
  island: IslandSettings; window: WindowSettings;
};
export type AppError = { code: string; message: string; seconds?: number; remaining?: number };
/** Last known identity (also while locked) for the lock screen user chip. */
export type Profile = { display_name: string; email: string; workspace_name: string; role: Role };
/** GET /api/desktop/workspaces item (see CONTRACT: optional endpoint; the picker is skipped when it is missing or has <= 1 item). */
export type WorkspaceItem = { id: string; name: string; role: Role; member_count: number; stats?: { open: number; revision: number; unread: number } };
export type WorkspaceList = { items: WorkspaceItem[]; current_id?: string };
export type View = 'home' | 'focus' | 'overview' | 'history' | 'spreadsheet' | 'insights' | 'prefs' | 'tasks' | 'calendar' | 'activity' | 'create' | 'notifications' | 'settings' | 'task';
export type NavTarget = { view: View; id?: string };
export type DiagItem = { name: string; status: 'ok' | 'warn' | 'fail'; detail: string };

export const DEFAULT_SHORTCUTS: Settings['shortcuts'] = {
  toggle: { key: 'Ctrl+Home', enabled: true }, quick_create: { key: 'Ctrl+Shift+N', enabled: true }, lock: { key: 'Ctrl+Shift+L', enabled: true },
  open_app: { key: 'Ctrl+Shift+O', enabled: false }, close_floating: { key: 'Ctrl+Shift+W', enabled: false },
};

export function toErr(e: unknown): AppError {
  if (e && typeof e === 'object' && 'message' in e) {
    const o = e as Record<string, unknown>;
    return { code: String(o.code ?? 'internal'), message: String(o.message), seconds: typeof o.seconds === 'number' ? o.seconds : undefined, remaining: typeof o.remaining === 'number' ? o.remaining : undefined };
  }
  return { code: 'internal', message: typeof e === 'string' ? e : 'Terjadi kesalahan tak terduga.' };
}
export const errMsg = (e: unknown) => {
  const x = toErr(e);
  return x.code === 'network' ? 'Tidak dapat terhubung ke server. Periksa koneksi internet.' : x.message;
};

const call = <T>(cmd: string, args?: Record<string, unknown>) => invoke<T>(cmd, args);

export const ipc = {
  getPhase: () => call<{ phase: Phase; settings: Settings; lockout_seconds: number; me: Me | null; profile: Profile | null }>('get_phase'),
  checkServer: (url: string) => call<{ ok: true }>('check_server', { url }),
  setupCreatePassword: (server_url: string, password: string) => call<{ recovery_code: string }>('setup_create_password', { serverUrl: server_url, server_url, password }),
  unlock: (password: string) => call<{ phase: Phase }>('unlock', { password }),
  recoverReset: (recovery_code: string, new_password: string) => call<{ recovery_code: string }>('recover_reset', { recoveryCode: recovery_code, recovery_code, newPassword: new_password, new_password }),
  resetLocal: (credential?: string) => call<object>('reset_local', credential !== undefined ? { credential } : {}),
  lockNow: () => call<object>('lock_now'),
  changePassword: (current: string, new_password: string) => call<object>('change_password', { current, newPassword: new_password, new_password }),
  regenerateRecovery: (password: string) => call<{ recovery_code: string }>('regenerate_recovery', { password }),
  wsLoginPassword: (email: string, password: string) => call<Me>('ws_login_password', { email, password }),
  wsOtpSend: (email: string) => call<object>('ws_otp_send', { email }),
  wsOtpVerify: (email: string, token: string) => call<Me>('ws_otp_verify', { email, token }),
  wsLogout: () => call<object>('ws_logout'),
  api: <T = unknown>(method: string, path: string, body?: unknown) => call<T>('api_request', { method, path, body: body ?? null }),
  refreshMe: () => call<Me>('refresh_me'),
  workspaces: () => call<WorkspaceList>('api_request', { method: 'GET', path: '/api/desktop/workspaces', body: null }),
  selectWorkspace: (workspace_id: string) => call<object>('api_request', { method: 'POST', path: '/api/desktop/workspaces/select', body: { workspace_id } }),
  checkFiles: (paths: string[]) => call<{ files: { path: string; name: string; size: number }[]; skipped: number }>('check_files', { paths }),
  islandFocus: () => call<object>('island_focus'),
  pickFile: () => call<{ path: string; name: string; size: number } | null>('pick_file'),
  uploadFile: (task_id: string, path: string) => call<{ version_id: string; file_name: string }>('upload_file', { taskId: task_id, task_id, path }),
  openWeb: (path?: string) => call<object>('open_web', { path: path ?? null }),
  getSettings: () => call<Settings>('get_settings'),
  saveSettings: (patch: Partial<Omit<Settings, 'island' | 'window'>> & { island?: Partial<IslandSettings>; window?: { snap_enabled: boolean } }) => call<Settings>('save_settings', { patch }),
  setShortcuts: (shortcuts: Settings['shortcuts']) => call<{ results: { action: string; ok: boolean; error?: string }[] }>('set_shortcuts', { shortcuts }),
  testShortcut: (key: string) => call<{ ok: boolean; error?: string }>('test_shortcut', { key }),
  panelClose: () => call<object>('panel_close'),
  panelMinimize: () => call<object>('panel_minimize'),
  pendingDrop: () => call<PendingDrop>('pending_drop'),
  clearPendingDrop: () => call<object>('clear_pending_drop'),
  panelFit: (height: number) => call<object>('panel_fit', { height }),
  panelMode: (mode: 'auth' | 'dock') => call<object>('panel_mode', { mode }),
  reloadInterface: () => call<object>('reload_interface'),
  restartApp: () => call<object>('restart_app'),
  reconnectBackend: () => call<{ ok: boolean; latency_ms: number }>('reconnect_backend'),
  clearCache: () => call<{ cleared_bytes: number }>('clear_cache'),
  runDiagnostics: () => call<{ items: DiagItem[] }>('run_diagnostics'),
  exportLogs: () => call<{ path: string } | null>('export_logs'),
  appVersion: () => call<{ app: string; tauri: string }>('app_version'),
  quitApp: () => call<object>('quit_app'),
  // Timer Focus (heartbeat runs in Rust; see src-tauri/src/timer.rs)
  timeTrack: (running: boolean) => call<void>('time_track', { running }),
  timeIdlePending: () => call<number | null>('time_idle_pending'),
  timeIdleClear: () => call<void>('time_idle_clear'),
  /** Tell every window (panel + island) that the timer changed, so each re-reads the timer state. */
  timeNotify: () => call<void>('time_notify'),
};

export function on<T>(event: string, cb: (p: T) => void): Promise<UnlistenFn> {
  return listen<T>(event, (e) => cb(e.payload));
}
