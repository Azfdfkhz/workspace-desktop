// Timer Focus client: API wrappers (CONTRACT.md §"Timer Focus") + a hook that keeps the state fresh.
// The heartbeat itself runs in Rust (src-tauri/src/timer.rs); this file never sends it.
import { useCallback, useEffect, useState } from 'react';
import { errMsg, ipc, on } from './ipc';
import { timeApi } from './timeapi';
import type { TimeState } from './timefmt';

export { timeApi };

export function useTimeState() {
  const [state, setState] = useState<TimeState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0); // server clock - local clock (ms)
  const [tick, setTick] = useState(() => Date.now());

  const apply = useCallback((s: TimeState) => {
    setState(s); setError(null);
    const t = Date.parse(s.server_time);
    if (!Number.isNaN(t)) setOffset(t - Date.now());
    ipc.timeTrack(!!s.running).catch(() => {}); // tells the Rust heartbeat loop whether to run
  }, []);
  const reload = useCallback(() => timeApi.state().then(apply).catch((e) => setError(errMsg(e))), [apply]);

  useEffect(() => {
    void reload();
    // 'time-changed': Rust saw the server close the session (idle / 4 h limit).
    const un = [on('time-changed', () => { void reload(); })];
    return () => { un.forEach((p) => p.then((f) => f()).catch(() => {})); };
  }, [reload]);

  const running = !!state?.running;
  useEffect(() => { // one 1 s interval, only while a session runs
    if (!running) return;
    setTick(Date.now());
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  return { state, error, reload, apply, setError, nowMs: tick + offset };
}
