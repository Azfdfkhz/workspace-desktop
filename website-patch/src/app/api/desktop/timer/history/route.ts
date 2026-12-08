import { z } from 'zod';
import { ApiError, ctx, dbError, json, parseQuery, route } from '@/lib/desktop/http';
import { todayKey } from '@/lib/datetime';
import { awalPekan } from '@/lib/kalender';
import { sesiRentang } from '@/lib/waktu-data';
import { barisRiwayat, batasIso, csvSesi, detik, labelRentang, perHari, rataPerTahap, statistik, tahapDari } from '@/lib/waktu';
export const dynamic = 'force-dynamic';

const MAKS_HARI = 366;
const kunci = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus YYYY-MM-DD').refine((k) => !Number.isNaN(Date.parse(`${k}T00:00:00Z`)), 'Tanggal tidak valid');

/** GET /api/desktop/timer/history?from=YYYY-MM-DD&to=YYYY-MM-DD[&format=csv]
 *  Riwayat waktu pribadi pada rentang tanggal WIB (default: Senin pekan ini s.d. hari ini). Memakai fungsi yang sama dengan halaman
 *  Riwayat Waktu / Insights web (`lib/waktu`, `lib/waktu-data`), jadi angka di desktop sama dengan web. Hanya milik sendiri (RLS time_sessions).
 *  Menambah satu route; tidak mengubah route yang ada. `format=csv` -> `{filename, csv}` (CSV yang sama dengan Ekspor web). */
export const GET = route(async (req) => {
  const c = await ctx(req);
  const hari = todayKey();
  const q = parseQuery(req, z.object({ from: kunci.optional(), to: kunci.optional(), format: z.enum(['json', 'csv']).default('json') }));
  const sampai = q.to ?? hari; const dari = q.from ?? awalPekan(sampai);
  if (dari > sampai) throw new ApiError(422, 'validation', 'Tanggal awal harus sebelum tanggal akhir.');
  if (Date.parse(`${sampai}T00:00:00Z`) - Date.parse(`${dari}T00:00:00Z`) > (MAKS_HARI - 1) * 86400000) throw new ApiError(422, 'validation', `Rentang maksimal ${MAKS_HARI} hari.`);
  const sw = await c.sb.rpc('time_sweep'); if (sw.error) dbError(sw.error);   // tutup sesi basi lebih dulu (0013)
  const { dariIso, sampaiIso } = batasIso(dari, sampai);
  const sesi = await sesiRentang(c.sb, dariIso, sampaiIso);
  if (q.format === 'csv') return json({ filename: `waktu-kerja-${dari}_${sampai}.csv`, csv: csvSesi(sesi) });
  const now = Date.now();
  const days = perHari(sesi, dari, sampai, now);
  const projectByTask = new Map(sesi.map((s) => [s.task_id, s.project_name ?? null]));
  return json({
    from: dari, to: sampai, label: labelRentang(dari, sampai), server_time: new Date(now).toISOString(),
    truncated: sesi.length >= 1000,   // sesiRentang dibatasi 1000 baris (batas PostgREST)
    sessions: sesi.map((s) => ({ id: s.id, task_id: s.task_id, kind: s.kind, title: s.task_title ?? 'Tugas', project: s.project_name ?? null, stage: tahapDari(s.task_title),
      started_at: s.started_at, ended_at: s.ended_at, end_reason: s.end_reason ?? null, seconds: detik(s, now) })),
    days: days.map((d) => ({ date: d.key, focus: d.fokus, rest: d.istirahat, sessions: d.sesi })),
    stats: (({ rataFokusPerHari, totalFokus, totalIstirahat, jumlahSesi, hariAktif }) => ({ avg_focus_per_active_day: rataFokusPerHari, total_focus: totalFokus, total_rest: totalIstirahat, sessions: jumlahSesi, active_days: hariAktif }))(statistik(days)),
    stages: rataPerTahap(sesi, now).map((t) => ({ stage: t.tahap, tasks: t.data, avg_focus: t.rata })),
    rows: barisRiwayat(sesi, now).map((b) => ({ date: b.tanggal, task_id: b.task_id, title: b.judul, project: projectByTask.get(b.task_id) ?? null, stage: b.tahap, focus: b.fokus, rest: b.istirahat, last_at: b.terakhir })),
  });
});
