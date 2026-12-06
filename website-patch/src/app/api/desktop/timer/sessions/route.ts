import { arr } from '@/components/ui';
import { ctx, dbError, json, route } from '@/lib/desktop/http';
import { todayKey } from '@/lib/datetime';
import { awalWibIso, tambahHari } from '@/lib/kalender';
export const dynamic = 'force-dynamic';

/** GET /api/desktop/timer/sessions — sesi timer HARI INI (WIB) milik pengguna, untuk panel "Sesi hari ini" di aplikasi desktop.
 *  Menambah satu route; tidak mengubah route timer yang sudah ada. Terbaca hanya milik sendiri (RLS pada time_sessions).
 *  `reference` = rata-rata waktu fokus tugas sejenis (time_reference, 0011) untuk tugas yang sedang berjalan; null bila pembanding < 3. */
export const GET = route(async (req) => {
  const c = await ctx(req);
  const hari = todayKey();
  const sw = await c.sb.rpc('time_sweep'); if (sw.error) dbError(sw.error); // tutup sesi basi lebih dulu (0013)
  const r = await c.sb.from('time_sessions')
    .select('id,task_id,kind,started_at,ended_at,end_reason,auto_reason,tasks(title,projects(name))')
    .gte('started_at', awalWibIso(hari)).lt('started_at', awalWibIso(tambahHari(hari, 1)))
    .order('started_at', { ascending: true }).limit(500);
  if (r.error) dbError(r.error);
  const rows = (r.data ?? []) as any[];
  const sessions = rows.map((s) => {
    const t = arr<any>(s.tasks)[0]; const p = arr<any>(t?.projects)[0];
    return { id: s.id, task_id: s.task_id, kind: s.kind, title: t?.title ?? 'Tanpa judul', subtitle: p?.name ?? null,
      started_at: s.started_at, ended_at: s.ended_at, end_reason: s.end_reason, auto_reason: s.auto_reason ?? null };
  });
  let reference: { avg_seconds: number; samples: number } | null = null;
  const open = rows.find((s) => !s.ended_at && s.kind === 'focus');
  if (open) {
    const ref = await c.sb.rpc('time_reference', { p_task: open.task_id });
    const row = ((ref.data ?? []) as any[])[0];
    if (!ref.error && row && row.avg_seconds != null) reference = { avg_seconds: Number(row.avg_seconds), samples: Number(row.n) };
  }
  return json({ sessions, reference, server_time: new Date().toISOString() });
});
