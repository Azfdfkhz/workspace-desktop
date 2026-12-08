import { dbError, idParam, json, ctx, route } from '@/lib/desktop/http';
export const dynamic = 'force-dynamic';

/** DELETE /api/desktop/timer/sessions/:id — hapus sesi SELESAI milik sendiri yang salah catat (sama dengan `hapusSesi` di web: RPC time_delete_session).
 *  Sesi yang masih berjalan atau milik orang lain tidak terhapus; RPC menjawab "Sesi tidak ditemukan atau masih berjalan" -> 409 conflict (lewat dbError). */
export const DELETE = route(async (req, { params }: { params: { id: string } }) => {
  const c = await ctx(req);
  const r = await c.sb.rpc('time_delete_session', { p_id: idParam(params.id) });
  if (r.error) dbError(r.error);
  return json({ ok: true });
});
