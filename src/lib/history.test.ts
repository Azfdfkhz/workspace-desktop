import { describe, expect, it } from 'vitest';
import { addDays, jam, monthStart, rangeFor, shortDate, weekStart, wibKey } from './history';

describe('history helpers (WIB, same rules as the web)', () => {
  it('wibKey rolls over at 17:00 UTC', () => {
    expect(wibKey(Date.parse('2026-12-05T16:59:00Z'))).toBe('2026-12-05');
    expect(wibKey(Date.parse('2026-12-05T17:00:00Z'))).toBe('2026-12-06');
  });
  it('week starts on Monday, month on the 1st', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // Sunday -> previous Monday
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(monthStart('2026-12-06')).toBe('2026-12-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });
  it('rangeFor', () => {
    const now = Date.parse('2026-12-05T05:00:00Z');
    expect(rangeFor('today', now)).toEqual({ from: '2026-12-05', to: '2026-12-05' });
    expect(rangeFor('week', now)).toEqual({ from: '2026-11-30', to: '2026-12-05' });
    expect(rangeFor('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-05' });
  });
  it('jam matches the web rounding', () => {
    expect(jam(0)).toBe('—'); expect(jam(20)).toBe('< 1 m'); expect(jam(51 * 60)).toBe('51 m');
    expect(jam(3600)).toBe('1 j 00 m'); expect(jam(5076)).toBe('1 j 25 m');
  });
  it('shortDate', () => { expect(shortDate('2026-12-05')).toBe('05 Des'); });
});
