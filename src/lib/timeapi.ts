// Timer Focus HTTP wrappers — React-free, shared by the panel (lib/time.ts) and the island (bubble.ts).
// Server contract = the website's own routes (team-workspace: src/app/api/desktop/timer/**, CHANGES-timer-idle.md):
//   GET  /api/desktop/timer                         -> { active: {id,task_id,task_title,kind,started_at,last_seen_at,confirmed_at}|null, rules }
//   POST /api/desktop/timer/{start|break|pause|stop|heartbeat}  (start {task_id} · pause {at?} · heartbeat {active}) -> { ok, ... }
//   GET  /api/desktop/timer/sessions                -> today's sessions (+ reference)   (route ikut di zip website, lihat CHANGES-desktop-timer-drive.md)
import { ipc } from './ipc';
import type { TimeSession, TimeState } from './timefmt';

const BASE = '/api/desktop/timer';
export type TimerRules = { heartbeat_seconds: number; active_window_seconds: number; idle_close_minutes: number; ask_after_minutes: number; max_unconfirmed_hours: number };
type Active = { id: string; task_id: string; task_title: string | null; kind: 'focus' | 'break'; started_at: string; last_seen_at: string; confirmed_at: string; task_focus_seconds?: number };
type TimerResp = { active: Active | null; rules: TimerRules };
type SessionsResp = { sessions: TimeSession[]; reference?: TimeState['reference']; server_time?: string; task_focus_seconds?: number };

const toSession = (a: Active, from?: TimeSession): TimeSession => ({
  id: a.id, kind: a.kind, task_id: a.task_id, title: a.task_title ?? from?.title ?? 'Tanpa judul', subtitle: from?.subtitle ?? null,
  started_at: a.started_at, ended_at: null, end_reason: null, auto_reason: null,
});

/** Reads the running session (`timer`) and, when the website has the `sessions` route, today's list. Without it the panel still works, just without history. */
async function state(): Promise<TimeState> {
  const [t, s] = await Promise.all([ipc.api<TimerResp>('GET', BASE), ipc.api<SessionsResp>('GET', `${BASE}/sessions`).catch(() => null)]);
  const list = s?.sessions ?? [];
  const running = t.active ? toSession(t.active, list.find((x) => x.id === t.active!.id)) : null;
  const sessions = running && !list.some((x) => x.id === running.id) ? [...list, running] : list;
  const focus_base = t.active?.task_focus_seconds ?? s?.task_focus_seconds ?? 0;
  return { running, sessions, server_time: s?.server_time ?? new Date().toISOString(), reference: s?.reference ?? null, rules: t.rules, history: !!s, focus_base };
}
/** Every action re-reads the state: the website's action routes only answer `{ ok }`. */
const then = <T,>(p: Promise<T>) => p.then(state);

export const timeApi = {
  state,
  /** Only a task you are PIC of can be timed; starting closes the running session ('switch') and sets the task to "Dikerjakan". */
  start: (task_id: string) => then(ipc.api('POST', `${BASE}/start`, { task_id })),
  /** Break on the same task (needs a running focus session). */
  break: () => then(ipc.api('POST', `${BASE}/break`, {})),
  /** `at` (ISO) = "Jeda sejak jam …": the server clamps it between session start and now. */
  pause: (at?: string) => then(ipc.api('POST', `${BASE}/pause`, at ? { at } : {})),
  stop: () => then(ipc.api('POST', `${BASE}/stop`, {})),
  /** "Masih dikerjakan": confirm real activity now. */
  confirm: () => ipc.api<{ ok: boolean; open: boolean }>('POST', `${BASE}/heartbeat`, { active: true }),
};
