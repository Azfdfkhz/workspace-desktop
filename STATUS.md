# STATUS PEKERJAAN — Workspace Desktop

## Batasan sandbox (penting)
Sandbox tidak punya jaringan: crate Rust & paket npm tidak bisa diunduh. Maka **belum ada yang dikompilasi atau dijalankan**.
Verifikasi yang dilakukan: `rustfmt` (parse Rust), transpile TypeScript (sintaks TS/TSX). Type-check penuh, `cargo build`, dan tes belum pernah jalan.
Harapkan beberapa error kompilasi kecil pada build pertama (lihat "Risiko").

## SELESAI (kode tertulis)
Backend (website, `team-workspace-main/`)
- `/api/desktop`: health, auth (password/otp/verify/refresh/logout), me, meta, tasks (list, detail, create), status, checklist, comments, review, notifications (list/read/read-all), uploads (+complete, signed URL langsung ke Supabase Storage), submissions.
- Auth Bearer + anon key → RLS & RPC yang sama dengan web; tanpa service-role key. Format error konsisten. Anti-duplikat task & submission.
- `middleware.ts` dikecualikan untuk `/api/desktop`. Tes unit `tests/unit/desktop-http.test.ts`.
Rust (`src-tauri/src`)
- Window bubble (drag, klik toggle, badge, state locked/offline), panel on-demand + destroy, tray, shortcut global dapat diubah (+cek konflik), Application Password Argon2id + recovery code + lockout persisten, token hanya di memori (sesi hilang saat exit/crash), refresh token otomatis, upload streaming + progres, poller notifikasi, notifikasi OS generik, Reload/Restart/Reconnect/Clear cache/Diagnostics/Export logs (log diredaksi), 37 command sesuai kontrak.
React (`src/`)
- Setup wizard, Lock + recovery + reset lokal, login Workspace (OTP/password), Beranda per role, daftar task (filter, paging), detail task (status, checklist, komentar, feedback, review manager), Quick Create, Submit Work (file/teks/link), Notifikasi, Pengaturan (umum, shortcut, keamanan, troubleshooting).

## BELUM / SEBAGIAN
1. Kompilasi, type-check, uji manual & E2E (Playwright/Rust tests) — belum bisa dijalankan.
2. Google Drive (Fase 7) — sengaja ditunda; menunggu OAuth/Picker di web (sesuai PRD).
3. Login Google OAuth di desktop (butuh loopback/deep link) — saat ini OTP email + password.
4. Launch at startup (autostart plugin) belum.
5. Klik notifikasi OS → buka task: plugin desktop tidak punya callback klik; notifikasi dibuka lewat bubble/tray.
6. Preview/buka lampiran; komentar hanya 5 terakhir; dark theme belum diuji visual.
7. Rate limit khusus untuk `/api/desktop/auth/*` (saat ini bergantung limit Supabase).
8. Verifikasi Wayland (X11 target awal), uji fullscreen/always-on-top, dan pengukuran RAM aktual di perangkat target.

## Keputusan yang menyimpang dari PRD (mohon konfirmasi)
- PRD berkonflik: header "Initial Platform: windows" vs isi "Linux Mint". Kode lintas-platform (Tauri); target bundle deb/appimage/nsis.
- Warna: PRD "soft blue", tetapi PRD juga minta senada website, yang hijau (#477967). Dipakai hijau; ubah di `--c-primary` (src/styles.css).
- Token tidak disimpan di OS keyring, melainkan hanya di memori (lebih ketat dan sesuai aturan "sesi tidak pulih setelah crash"). Konsekuensi: login ulang tiap peluncuran (memang diminta PRD).
- Upload file tidak lewat Next.js (limit body Vercel 4,5 MB) tetapi PUT langsung ke signed URL Supabase.

## Risiko kompilasi Rust yang paling mungkin
`ShortcutEvent::state()`, `reqwest::Body::wrap_stream` (bound Send/Sync), `FilePath::into_path` & `blocking_save_file`, `TrayIconBuilder::show_menu_on_left_click`, `WebviewWindow::eval/destroy`, `WebviewUrl::App` dengan query string, `app.restart()` bertipe `!`.
Konfigurasi: argumen invoke memakai snake_case (`rename_all`); UI mengirim camel+snake sekaligus.
