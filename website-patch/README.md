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
