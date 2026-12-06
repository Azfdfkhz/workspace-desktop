import { describe, expect, it } from 'vitest';
import { AVATAR_COLORS, ago, colorFor, inThisWeek, dueLabel, greeting, initials, stepIndex } from './format';

// Fixed "now": 2026-12-01 10:00 WIB (= 03:00Z). All labels are WIB like the website.
const now = Date.parse('2026-12-01T03:00:00Z');
const wib = (s: string) => new Date(`${s}+07:00`).toISOString();

describe('format helpers (ported from team-workspace)', () => {
  it('dueLabel: relative day names in WIB', () => {
    expect(dueLabel(wib('2026-12-01T17:00:00'), now)).toBe('Hari ini, 17.00');
    expect(dueLabel(wib('2026-12-02T10:05:00'), now)).toBe('Besok, 10.05');
    expect(dueLabel(wib('2026-11-30T17:00:00'), now)).toBe('Kemarin, 17.00');
    expect(dueLabel(wib('2026-12-04T13:00:00'), now)).toBe('Jumat, 13.00');
    expect(dueLabel(wib('2026-12-20T09:00:00'), now)).toBe('20 Des, 09.00');
  });
  it('dueLabel: day boundary uses WIB, not UTC (00:30 WIB is still "today" on the WIB date)', () => {
    expect(dueLabel(wib('2026-12-01T00:30:00'), now)).toBe('Hari ini, 00.30');
  });
  it('greeting by WIB hour', () => {
    const at = (h: number) => Date.parse(`2026-12-01T${String(h).padStart(2, '0')}:00:00+07:00`);
    expect([6, 12, 16, 21].map((h) => greeting(at(h)))).toEqual(['Selamat pagi', 'Selamat siang', 'Selamat sore', 'Selamat malam']);
  });
  it('colorFor is stable and from the shared palette', () => {
    expect(colorFor('project-1')).toBe(colorFor('project-1'));
    expect(AVATAR_COLORS).toContain(colorFor('abc'));
    expect(AVATAR_COLORS).toHaveLength(6);
  });
  it('stepIndex: revision returns to "Dikerjakan"; cancelled has no step', () => {
    expect(['todo', 'in_progress', 'revision', 'in_review', 'completed', 'cancelled'].map(stepIndex)).toEqual([0, 1, 1, 2, 3, -1]);
  });
  it('initials', () => { expect(initials('Rina Mahendra')).toBe('RM'); expect(initials(null)).toBe('?'); });
});

describe('ago / inThisWeek', () => {
  it('ago: relative labels', () => {
    expect(ago('2026-12-01T02:59:40Z', now)).toBe('baru saja');
    expect(ago('2026-12-01T02:50:00Z', now)).toBe('10 mnt lalu');
    expect(ago('2026-12-01T01:00:00Z', now)).toBe('2 jam lalu');
    expect(ago(wib('2026-11-30T20:00:00'), now)).toBe('Kemarin');
    expect(ago(wib('2026-11-27T09:00:00'), now)).toBe('27 Nov');
  });
  it('inThisWeek: Monday-based, WIB (2026-12-01 is a Tuesday)', () => {
    expect(inThisWeek(wib('2026-11-30T09:00:00'), now)).toBe(true);
    expect(inThisWeek(wib('2026-11-29T20:00:00'), now)).toBe(false);
    expect(inThisWeek(wib('2026-12-01T09:00:00'), now)).toBe(true);
  });
});
