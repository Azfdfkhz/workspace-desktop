import { describe, expect, it } from 'vitest';
import { autoClosed, barSegments, clockSecs, fmtClock, fmtCompact, fmtDurLong, fmtDurShort, hm, sessionSecs, totals, type TimeSession } from './timefmt';

const S = (o: Partial<TimeSession>): TimeSession => ({
  id: 'x', kind: 'focus', title: 'T', subtitle: null, task_id: null,
  started_at: '2026-12-05T02:00:00Z', ended_at: null, end_reason: null, auto_reason: null, ...o,
});

describe('timefmt', () => {
  it('formats clocks and durations', () => {
    expect(fmtClock(5076)).toBe('01:24:36');
    expect(fmtClock(-5)).toBe('00:00:00');
    expect(fmtDurLong(8100)).toBe('2 jam 15 menit');
    expect(fmtDurLong(7200)).toBe('2 jam');
    expect(fmtDurLong(900)).toBe('15 menit');
    expect(fmtDurShort(5076)).toBe('1 j 24 m');
    expect(fmtDurShort(3060)).toBe('51 m');
  });
  it('orb label switches from mm:ss to h:mm at one hour', () => {
    expect(fmtCompact(252)).toBe('04:12');
    expect(fmtCompact(3599)).toBe('59:59');
    expect(fmtCompact(5076)).toBe('1:24');
  });
  it('shows WIB time', () => { expect(hm('2026-12-05T02:51:00Z')).toBe('09.51'); });
  it('counts a running session up to now and totals by kind', () => {
    const now = Date.parse('2026-12-05T04:00:00Z');
    const list = [S({ ended_at: '2026-12-05T02:51:00Z' }), S({ id: 'b', kind: 'break', started_at: '2026-12-05T02:51:00Z', ended_at: '2026-12-05T03:06:00Z' }), S({ id: 'c', started_at: '2026-12-05T03:06:00Z' })];
    expect(sessionSecs(list[2]!, now)).toBe(54 * 60);
    expect(totals(list, now)).toEqual({ focus: 51 * 60 + 54 * 60, rest: 15 * 60 });
  });
  it('bar segments sum to 100 and skip empty sessions', () => {
    const now = Date.parse('2026-12-05T04:00:00Z');
    const seg = barSegments([S({ ended_at: '2026-12-05T03:00:00Z' }), S({ id: 'z', started_at: '2026-12-05T03:00:00Z', ended_at: '2026-12-05T03:00:00Z' }), S({ id: 'b', kind: 'break', started_at: '2026-12-05T03:00:00Z' })], now);
    expect(seg.length).toBe(2);
    expect(Math.round(seg.reduce((a, s) => a + s.pct, 0))).toBe(100);
  });
  it('reports an auto-closed last session only when nothing runs', () => {
    const closed = S({ ended_at: '2026-12-05T03:00:00Z', end_reason: 'auto', auto_reason: 'idle' });
    expect(autoClosed([closed], false)?.auto_reason).toBe('idle');
    expect(autoClosed([closed], true)).toBeNull();
    expect(autoClosed([S({ ended_at: '2026-12-05T03:00:00Z', end_reason: 'pause' })], false)).toBeNull();
  });
  it('clock = finished focus on the task + running session (like the website); a break counts only itself', () => {
    const now = Date.parse('2026-12-05T02:10:00Z'); // the helper session started at 02:00 -> 600 s running
    expect(clockSecs({ focus_base: 3600 }, S({}), now)).toBe(4200);
    expect(clockSecs({ focus_base: 3600 }, S({ kind: 'break' }), now)).toBe(600);
    expect(clockSecs(null, S({}), now)).toBe(600);
  });
});
