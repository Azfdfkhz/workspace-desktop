// Pure helpers for Timer Focus (no Tauri / React imports, so they are unit-testable).
export type TimeKind = 'focus' | 'break';
export type AutoReason = 'idle' | 'limit';
export type TimeSession = {
  id: string; kind: TimeKind; title: string; subtitle: string | null; task_id: string | null;
  started_at: string; ended_at: string | null;
  /** 'manual' | 'pause' | 'finish' | 'switch' | 'auto' … (free text from the server). */
  end_reason: string | null;
  /** Set only when end_reason = 'auto' (migration 0013). */
  auto_reason: AutoReason | null;
};
export type TimeState = {
  /** The session that is running now (also present in `sessions`). */
  running: TimeSession | null;
  /** Today's sessions (WIB day), any order. Only the running one when `history` is false. */
  sessions: TimeSession[];
  /** Server clock, to correct for a wrong local clock. */
  server_time: string;
  /** Average of similar finished work (`time_reference`), if the server has enough data. */
  reference?: { avg_seconds: number; samples: number } | null;
  /** Rules the server applies (read from `GET timer`, never hard-coded). */
  rules?: { heartbeat_seconds: number; active_window_seconds: number; idle_close_minutes: number; ask_after_minutes: number; max_unconfirmed_hours: number };
  /** The website's `timer/sessions` route answered, so `sessions` is the real day history. */
  history?: boolean;
  /** Seconds of FINISHED focus on the running task (all days) — the website's clock starts from this, then counts up. */
  focus_base?: number;
};

const p2 = (n: number) => String(n).padStart(2, '0');

export function sessionSecs(s: Pick<TimeSession, 'started_at' | 'ended_at'>, nowMs: number): number {
  const end = s.ended_at ? Date.parse(s.ended_at) : nowMs;
  return Math.max(0, Math.floor((end - Date.parse(s.started_at)) / 1000));
}

/** Seconds shown on the clock, same as the website's timer card: focus = finished focus on the task + the running session; break = the break only. */
export function clockSecs(state: Pick<TimeState, 'focus_base'> | null, s: Pick<TimeSession, 'kind' | 'started_at' | 'ended_at'>, nowMs: number): number {
  return sessionSecs(s, nowMs) + (s.kind === 'focus' ? Math.max(0, state?.focus_base ?? 0) : 0);
}

export function totals(list: TimeSession[], nowMs: number): { focus: number; rest: number } {
  let focus = 0; let rest = 0;
  for (const s of list) { const d = sessionSecs(s, nowMs); if (s.kind === 'break') rest += d; else focus += d; }
  return { focus, rest };
}

/** 4824 -> "01:20:24" */
export function fmtClock(sec: number): string {
  const t = Math.max(0, Math.floor(sec));
  return `${p2(Math.floor(t / 3600))}:${p2(Math.floor((t % 3600) / 60))}:${p2(t % 60)}`;
}
/** Orb label: under 1 h "54:12" (mm:ss), from 1 h "1:24" (h:mm). */
export function fmtCompact(sec: number): string {
  const t = Math.max(0, Math.floor(sec)); const h = Math.floor(t / 3600);
  return h > 0 ? `${h}:${p2(Math.floor((t % 3600) / 60))}` : `${p2(Math.floor(t / 60))}:${p2(t % 60)}`;
}
/** 8100 -> "2 jam 15 menit" · 900 -> "15 menit" */
export function fmtDurLong(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60); const h = Math.floor(m / 60);
  return h > 0 ? (m % 60 ? `${h} jam ${m % 60} menit` : `${h} jam`) : `${m} menit`;
}
/** 5076 -> "1 j 24 m" · 3060 -> "51 m" */
export function fmtDurShort(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60); const h = Math.floor(m / 60);
  return h > 0 ? `${h} j ${m % 60} m` : `${m} m`;
}
/** ISO -> "09.51" in WIB (Asia/Jakarta), like the rest of the app. */
export function hm(iso: string | number): string {
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  return `${p2(d.getUTCHours())}.${p2(d.getUTCMinutes())}`;
}

export const byStart = (list: TimeSession[]) => [...list].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));

/** Segmented day bar: share of each session in the day's total (sums to 100). */
export function barSegments(list: TimeSession[], nowMs: number): { id: string; kind: TimeKind; pct: number }[] {
  const rows = byStart(list).map((s) => ({ id: s.id, kind: s.kind, d: sessionSecs(s, nowMs) })).filter((r) => r.d > 0);
  const sum = rows.reduce((a, r) => a + r.d, 0);
  return sum === 0 ? [] : rows.map((r) => ({ id: r.id, kind: r.kind, pct: (r.d / sum) * 100 }));
}

/** The newest session when the server closed it by itself and nothing runs now (shown as a notice with "Lanjutkan"). */
export function autoClosed(list: TimeSession[], running: boolean): TimeSession | null {
  if (running) return null;
  const sorted = byStart(list);
  const last = sorted[sorted.length - 1];
  return last && last.end_reason === 'auto' && last.ended_at ? last : null;
}
export const autoText = (r: AutoReason | null) =>
  r === 'limit' ? 'sudah 4 jam tanpa konfirmasi aktif' : 'tidak ada sinyal dari aplikasi selama 30 menit';

/** The newest focus session (to resume it after a break / pause). */
export function lastFocus(list: TimeSession[]): TimeSession | null {
  const f = byStart(list).filter((s) => s.kind === 'focus');
  return f[f.length - 1] ?? null;
}
