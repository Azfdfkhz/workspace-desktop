# Patch website: route `GET /api/desktop/timer/sessions`

Satu file baru, tanpa migrasi dan tanpa mengubah route yang ada. Salin ke repo website dengan path yang sama:

    src/app/api/desktop/timer/sessions/route.ts

Isi respons: `{ sessions: [{id, task_id, kind, title, subtitle, started_at, ended_at, end_reason, auto_reason}], reference, server_time }`
(sesi hari ini menurut WIB, urut naik; `reference` = rata-rata waktu fokus tugas sejenis).

Tanpa route ini aplikasi desktop tetap bisa memulai, istirahat, jeda, dan selesai; yang tidak muncul hanya daftar "Sesi hari ini"
(hanya sesi berjalan), total fokus/istirahat hari ini, kotak Referensi, dan notifikasi "dihentikan otomatis".
`GET /timer/sessions` tidak bentrok dengan `[action]/route.ts` karena yang itu hanya mengekspor POST dan segmen statis menang.

Belum dijalankan: sandbox tidak punya `node_modules` website, jadi route ini belum di-typecheck atau dites. Impor yang dipakai
(`arr`, `todayKey`, `awalWibIso`, `tambahHari`, `ctx`, `dbError`, `json`, `route`) sudah saya cocokkan dengan ekspor di kode website.


## Tambahan: riwayat waktu (Work History, Time Spreadsheet, Insights)
Dua file baru di `src/app/api/desktop/timer/`, tanpa migrasi, tanpa mengubah route yang ada:
- `history/route.ts` — `GET timer/history?from&to[&format=csv]` memakai `lib/waktu` + `lib/waktu-data` milik web (angka sama dengan halaman Riwayat Waktu / Insights / Ekspor).
- `sessions/[id]/route.ts` — `DELETE`, memanggil RPC `time_delete_session` (sama dengan `hapusSesi` di web).
Catatan: `timer/sessions/route.ts` di folder ini sudah ada di website (zip `team-workspace-main_6`), jangan ditimpa.
Belum dijalankan: sandbox tanpa `node_modules` website; impor dicocokkan manual dengan ekspor `lib/desktop/http`, `lib/waktu`, `lib/waktu-data`, `lib/kalender`, `lib/datetime`. Jalankan `npm run typecheck` di repo website, lalu uji dengan akun yang punya sesi waktu.
