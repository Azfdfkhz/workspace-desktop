import { describe, expect, it } from 'vitest';
import { bagiTugas, inputToIso, ringkas } from './tugas';
import type { TaskSummary } from '../lib/ipc';

const mk = (id: string, status: TaskSummary['status'], due: string | null): TaskSummary => ({ id, title: id, status, priority: 'medium', due_at: due, overdue: false, project: null, assignees: [] });
// Wednesday 2026-12-02 10:00 WIB
const NOW = Date.parse('2026-12-02T10:00:00+07:00');

describe('bagiTugas (same rules as the web)', () => {
  const all = [
    mk('telat', 'in_progress', '2026-12-01T17:00:00+07:00'), mk('revisi', 'revision', '2026-12-20T17:00:00+07:00'),
    mk('besok', 'todo', '2026-12-03T09:00:00+07:00'), mk('jumat', 'todo', '2026-12-04T09:00:00+07:00'), mk('nanti', 'todo', '2026-12-30T09:00:00+07:00'),
    mk('tanpa', 'todo', null), mk('beres', 'completed', '2026-11-20T09:00:00+07:00'),
  ];
  it('hari ini = revisi + terlambat/hari ini, lalu segera (<=3 hari)', () => {
    const b = bagiTugas(all, 'hari-ini', NOW);
    expect(b[0]!.items.map((t) => t.id)).toEqual(['revisi', 'telat']);
    expect(b[1]!.items.map((t) => t.id)).toEqual(['besok', 'jumat']);
  });
  it('minggu ini (Senin-Minggu WIB), nanti, semua, selesai', () => {
    expect(bagiTugas(all, 'minggu-ini', NOW)[0]!.items.map((t) => t.id)).toEqual(['telat', 'besok', 'jumat']);
    expect(bagiTugas(all, 'nanti', NOW)[0]!.items.map((t) => t.id).sort()).toEqual(['nanti', 'revisi', 'tanpa']);
    expect(bagiTugas(all, 'semua', NOW)[0]!.items).toHaveLength(6);
    expect(bagiTugas(all, 'selesai', NOW)[0]!.items.map((t) => t.id)).toEqual(['beres']);
  });
  it('ringkas', () => { expect(ringkas(all, NOW)).toEqual({ aktif: 6, telat: 1, revisi: 1, review: 0 }); });
});
describe('inputToIso', () => {
  it('reads datetime-local as WIB', () => { expect(inputToIso('2026-12-01T09:00')).toBe('2026-12-01T02:00:00.000Z'); expect(inputToIso('')).toBeNull(); });
});
