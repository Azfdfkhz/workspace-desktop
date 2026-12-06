import { describe, expect, it } from 'vitest';
import { deadlineCaption, deadlinePill, idlePill, idleText, minutesUntil, notifPill, overduePill, revisionPill, taskBadge } from './pills';

const now = Date.parse('2026-12-01T10:00:00Z');
const at = (min: number) => new Date(now + min * 60000).toISOString();

describe('island pills', () => {
  it('shows a deadline pill only within 60 minutes', () => {
    expect(deadlinePill({ id: 't1', title: 'Susun wireframe harga', due_at: at(52) }, now)?.caption).toBe('Deadline 52 menit lagi');
    expect(deadlinePill({ id: 't1', title: 'x', due_at: at(90) }, now)).toBeNull();
    expect(deadlinePill({ id: 't1', title: 'x', due_at: at(-5) }, now)).toBeNull();
    expect(deadlinePill({ id: 't1', title: 'x', due_at: null }, now)).toBeNull();
  });
  it('formats deadline captions', () => {
    expect(deadlineCaption(0)).toBe('Deadline sekarang');
    expect(deadlineCaption(60)).toBe('Deadline 1 jam lagi');
    expect(deadlineCaption(75)).toBe('Deadline 1 jam 15 menit lagi');
    expect(minutesUntil('nope', now)).toBeNull();
  });
  it('overdue and revision persist; others auto-dismiss', () => {
    expect(overduePill(1, { id: 'a', title: 'Poster kampanye Desember' }).persist).toBe(true);
    expect(revisionPill({ id: 'a', title: 'Poster' }).persist).toBe(true);
    expect(notifPill({ id: '1', event_type: 'task_assigned', title: 'Riset kompetitor', resource_id: 't9' }, false)).toMatchObject({ kind: 'new', persist: false, taskId: 't9' });
    expect(notifPill({ id: '2', event_type: 'task_approved', title: 'Audit konten', resource_id: null }, false).kind).toBe('approved');
  });
  it('maps review notifications by role', () => {
    const n = { id: '3', event_type: 'result_submitted', title: 'Poster v2', resource_id: 't2' };
    expect(notifPill(n, true)).toMatchObject({ kind: 'leader', action: { label: 'Review', style: 'green' } });
    expect(notifPill(n, false)).toMatchObject({ kind: 'waiting' });
  });
  it('revision requested wins over other keywords and unknown types are generic', () => {
    expect(notifPill({ id: '4', event_type: 'revision_requested', title: 'Poster', resource_id: 't3' }, true).kind).toBe('revision');
    expect(notifPill({ id: '5', event_type: 'mention', title: 'Dimas menyebutmu', resource_id: null }, false)).toMatchObject({ kind: 'generic', action: { to: 'notifications' } });
  });
  it('badges and idle text', () => {
    expect(taskBadge({ status: 'revision', overdue: false })).toEqual({ text: 'Revisi', tone: 'bad' });
    expect(taskBadge({ status: 'in_progress', overdue: true }).text).toBe('Terlambat');
    // same labels/tones as the website STATUS map (team-workspace/src/components/ui.tsx)
    expect(taskBadge({ status: 'in_progress', overdue: false })).toEqual({ text: 'Dikerjakan', tone: 'ok' });
    expect(taskBadge({ status: 'in_review', overdue: false })).toEqual({ text: 'Direview', tone: 'warn' });
    expect(taskBadge({ status: 'todo', overdue: false })).toEqual({ text: 'To do', tone: '' });
    expect(taskBadge({ status: 'not_started', overdue: false })).toEqual({ text: 'Belum mulai', tone: '' });
    expect(idleText({ active: 3, overdue: 1, inReview: 1, revision: 0, offline: false })).toEqual({ title: '3 task aktif', parts: [{ text: '1 terlambat', bad: true }, { text: '1 direview' }] });
    expect(idleText({ active: 0, overdue: 0, inReview: 0, revision: 0, offline: false }).parts[0]!.text).toBe('Semua beres');
  });
  it('asks "Masih mengerjakan?" with two answers and never auto-dismisses', () => {
    const p = idlePill('10.06');
    expect(p).toMatchObject({ kind: 'idle', persist: true, caption: 'Tidak ada aktivitas sejak 10.06', action2: { label: 'Jeda sejak 10.06' } });
    expect(p.action?.label).toBe('Masih dikerjakan');
  });
});
