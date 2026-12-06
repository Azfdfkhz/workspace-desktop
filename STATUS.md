# STATUS — Workspace Desktop

## Kedip tiap ganti halaman / klik, tahap 3 (terbaru)
- **Fade-in layar dihapus** (tahap 2 saya menambahkannya: opacity 0 → 1 setiap layar mount terbaca sebagai kedip). Layar kini berganti langsung. Skeleton juga statis (tanpa pulse).
- **Cache lintas layar:** `useAsync(fn, deps, cacheKey)` + cache daftar Tugas. Kembali ke Beranda/Tugas/Notifikasi/Focus/detail tugas menampilkan data terakhir seketika lalu menyegarkan diam-diam; tidak ada frame kosong/"Memuat…". Cache dibersihkan saat kunci/login/pilih workspace (`App.tsx`).
- **Jendela panel kini opak** (`windows.rs`: `.transparent(false)`; CSS auth memakai warna canvas). WebView transparan di Windows/Linux menggabung ulang seluruh jendela di tiap repaint, sumber kedip yang tidak bisa diperbaiki lewat CSS. Konsekuensi: jendela panel bersudut persegi (tanpa margin transparan di sekitar kartu login). Jendela island tetap transparan.
- Belum dites di Tauri sungguhan; `rustfmt` + sintaks TSX saja.

## Island: transisi hover-keluar halus ala Dynamic Island (terbaru)
- Penyebab kedip saat kursor keluar: `render()` mengganti isi kapsul seketika (peek → idle) di frame pertama, sementara lebar/tinggi baru beranimasi 280 ms → isi "terpotong". Kini isi lama dipindah ke `.ghost` yang memudar 150 ms, isi baru fade-in 220 ms (tunda 70 ms), selama kapsul berubah bentuk (`capsule.css`, `bubble.ts` render). Tidak dipakai untuk Control Center.
- Morph ukuran 380 ms dengan kurva `--i-spring` (`cubic-bezier(.32,.72,0,1)`, gaya iOS: awal cepat, akhir lembut); warna/border 260 ms.
- Jendela island baru diciutkan 440 ms setelah render (sebelumnya 340 ms), di atas durasi morph, agar tidak mengecil di bawah kapsul yang sedang bergerak.
- Belum dites di Tauri sungguhan (hanya `tsc`). Bila masih kedip, curigai resize jendela oleh Rust (`island_resize`) di Windows/WebKitGTK.

## Sesi diingat: setelah restart cukup PIN (terbaru)
**Sebelumnya:** token sesi hanya di memori dan `logout` ke server dipanggil saat keluar/restart → setiap aplikasi dibuka lagi harus login e-mail/OTP walau PIN benar.
**Sekarang:** refresh token disimpan di penyimpanan kredensial OS (`src-tauri/src/vault.rs`, crate `keyring`: Windows Credential Manager, macOS Keychain, Secret Service/gnome-keyring di Linux). Dibaca HANYA setelah PIN benar: `commands::unlock` → `api::restore` (refresh ke server, ambil `me`, mulai poller). Token rotasi disimpan ulang di `ensure_token`.
- Dihapus: logout ke server saat keluar, restart, dan `RunEvent::Exit`. Tetap menghapus token: tombol Keluar (`ws_logout`), refresh ditolak server, reset lokal, reset PIN lewat recovery code.
- Tanpa penyimpanan kredensial (mis. Linux tanpa gnome-keyring) atau jaringan mati saat unlock: perilaku lama (layar login); token tersimpan tidak dihapus bila hanya masalah jaringan.
- Linux: butuh `libdbus-1-dev` (BUILD.md diperbarui) dan gnome-keyring/KWallet berjalan.
**Belum diuji:** `cargo check` (sandbox tanpa crate/jaringan), `Cargo.lock` belum memuat `keyring` → jalankan `cargo check` tanpa `--locked` agar lock diperbarui; nama fitur `keyring` v3 (`sync-secret-service`, `crypto-rust`) dari ingatan, cocokkan dengan dokumentasi bila build gagal. Hanya `rustfmt` yang mengurai file.

## Perbaikan animasi & klik glitch, tahap 2 (terbaru)
**Penyebab & perbaikan**
- `useAsync` (ui.tsx): `reload()` mengganti isi layar dengan "Memuat…" lalu kembali ke daftar → kedip setiap selesai aksi. Kini stale-while-revalidate: `loading` hanya sampai data pertama datang, reload berikutnya memakai `refreshing`; respons lama tidak menimpa yang baru (`seq`).
- Daftar Tugas: saat filter/cari diganti, daftar lama tetap tampil (redup) alih-alih kosong + spinner; tombol "Muat lagi" tidak hilang-muncul. Placeholder `Skeleton` menjaga tinggi supaya konten tidak mendorong layout.
- `.scroll { scrollbar-gutter: stable }`: scrollbar muncul/hilang saat konten datang menggeser lebar halaman.
- `.btn`: `active:scale(.99)` + `transition` (termasuk transform) dihapus → klik tidak "bergetar"; kini hanya transisi warna. `.input` juga hanya `transition-colors`.
- Tombol/nav/pill/title bar tidak bisa terseleksi teksnya (klik ganda sebelumnya menyorot teks = kedip); input tetap bisa diseleksi.
- Layar baru fade-in opacity 140 ms saja (tanpa transform/blur), mati bila reduce-motion.
- Island: `render()` membangun ulang DOM setiap perubahan data, sehingga animasi `pop` (peek, pill, orb, tip, quick menu) terputar ulang → kedip. Kini hanya berjalan lewat `#bubble.enter` saat tampilan/tab/menu benar-benar berganti; render ulang di tengah animasi melanjutkan progres lewat `--enter-delay` negatif.
- `backdrop-filter: blur` pada kapsul idle dihapus (kapsul sudah opak; blur pada jendela transparan memicu kedip).
- Panel pusat island: saat layar yang sama dirender ulang, fokus + posisi kursor input dipindahkan ke elemen kembarannya (mengetik tidak terputus).
**Verifikasi:** `tsc` strict (stub Tauri) untuk `bubble.ts` + island: bersih. File TSX React hanya dicek sintaks (tanpa tipe React/`node_modules`, sandbox tanpa jaringan). Belum: `npm install`, build Vite, tampilan di Tauri sungguhan. Resize jendela island oleh Rust (`island_resize`) tidak diubah dan tidak bisa dites di sini; bila masih ada lompatan saat island membesar/mengecil, itu sumber berikutnya.

## Timer sama dengan website + upload ke Google Drive (terbaru)
**Timer** (acuan: `TimerCard`, `TimerGuard`, `time/actions.ts`, migrasi 0011 + 0013 di website)
- Jam kini = total fokus SELESAI pada tugas + sesi berjalan (seperti kartu timer website), bukan hanya lama sesi. Istirahat menghitung istirahatnya saja dan menampilkan "fokus di tugas ini". Di island (kapsul, tab Timer, orb, panel Focus) dan Focus Workspace. Sumber: `task_focus_seconds` dari `GET timer` / `timer/sessions`.
- Route `timer/sessions` yang dulu hanya ada di `website-patch/` kini ikut di zip website (jadi "Sesi hari ini", Lanjutkan setelah Jeda, Referensi tampil tanpa langkah manual). `website-patch/` dihapus.
- "Masih mengerjakan?" kini muncul **di island** (pill dengan "Masih dikerjakan" / "Jeda sejak HH.MM"), tidak hanya di layar Focus yang sering sedang tertutup. Jawaban di island, panel Focus, dan website memakai aturan server yang sama.
- Deteksi idle OS sebelumnya hanya Windows; di Linux/macOS dianggap selalu aktif, jadi timer yang lupa dijeda tidak pernah berhenti sendiri dan tidak pernah bertanya. Kini: macOS `ioreg`, Linux `xprintidle` (X11) atau IdleMonitor Mutter/Muffin lewat `gdbus` (GNOME, Cinnamon/Linux Mint). Bila tak satu pun ada, tetap dianggap aktif (di Linux Mint pasang `xprintidle` bila perlu: `sudo apt install xprintidle`).
- `timer/start` di website kini ikut memperbarui baris Spreadsheet saat status jadi Dikerjakan (seperti tombol Mulai fokus di web).

**Upload file**
- Upload dari desktop kini ke **Google Drive** (folder Akar/Project/Tugas, sama dengan web): resumable per 4 MB, memori konstan, otomatis lanjut bila koneksi putus, **semua jenis dan ukuran file**. Rute web baru `drive-upload` (+ `/complete`). Batas 10 MB, filter jenis file di dialog, dan daftar ekstensi dihapus dari alur Drive.
- Cadangan: bila Google Drive belum terhubung di workspace, desktop memakai Supabase Storage seperti dulu (maks 10 MB, pdf/gambar/txt/md/docx/xlsx/pptx) dengan pesan yang menjelaskan alasannya.
- Teks 10 MB di island, bubble, dan layar Kirim hasil diganti.

**Belum / jujur**
- Belum dijalankan: `npm install`, build Vite, `cargo check`, build Tauri, dan route website (sandbox tanpa jaringan). Lolos: `tsc` strict untuk `bubble.ts` + island + lib (stub Tauri), tes `timefmt` (7) dan `pills` (7) lewat shim; `rustfmt` mengurai `timer.rs`, `api.rs`, `commands.rs`.
- `focus.tsx` (React) hanya diubah kecil dan belum di-typecheck karena sandbox tanpa tipe React.
- Yang paling perlu dites sungguhan: upload file >10 MB ke Drive, "Masih mengerjakan?" setelah idle (turunkan `ask_after_minutes` sementara), dan `xprintidle`/`gdbus` di Linux Mint.

---
## Perbaikan 404 timer (terbaru)
**Penyebab:** desktop memanggil `/api/desktop/time/*` (tebakan di tahap 1), sedangkan website menyediakan `/api/desktop/timer` dan `/timer/{start|break|pause|stop|heartbeat}`. Bentuk datanya juga beda (timer selalu terikat tugas: `start {task_id}`; `break` tanpa body; `stop` bukan `finish`; heartbeat menjawab `open`, bukan `running`).
**Perubahan:** `lib/timeapi.ts` dan `src-tauri/src/timer.rs` mengikuti kontrak website; layar Focus kini memilih TUGAS (bukan teks bebas) untuk mulai/ganti; aturan idle dibaca dari `rules` (tanya setelah 90 menit; heartbeat `active:false` sampai dijawab). Satu route baru untuk website: `website-patch/` (`GET /api/desktop/timer/sessions`) untuk "Sesi hari ini", total, dan Referensi; tanpa route itu timer tetap jalan tanpa riwayat.
**Belum diuji:** semuanya terhadap server sungguhan; `tsc` (stub) lolos, Rust belum di-`cargo check`.

---
## Island & Bubble timer — tahap 3 (terbaru)
`bubble.ts` + `island/capsule.css`: kapsul ringkas dengan timer, tab "Timer" di pratinjau hover (judul, subjudul, jam, chip Fokus/Istirahat, Jeda/Istirahat, Buka Focus Workspace), orb bubble berisi waktu (hijau; pasir saat istirahat), panel Focus saat orb diklik. Token palet Calm kini dipakai island (`design/calm-tokens.css`, kapsul `#2B302A`). `time_notify` (Rust) menyinkronkan panel ↔ island; `lib/timeapi.ts` bebas React supaya bundle island tidak menarik React.
**Belum:** tooltip hover pada orb (jendela bubble dipotong sesuai ukuran konten), Break Reminder, Overview/Work History/Time Spreadsheet/Insights/Preferences. **Verifikasi:** `tsc` (stub) lolos termasuk `bubble.ts`; tes `timefmt` lolos; tampilan visual dan Rust belum dijalankan.

---
## Restyle "Calm Productivity" — tahap 2 (terbaru)
Sumber: zip desain ke-2 (Beranda, Tugas, Detail Tugas, Buat Tugas, Notifikasi, Pengaturan). Warna diambil dari piksel PNG → `src/design/calm.css` (hanya tema terang; gelap tetap dari `tokens.css`). **Blok `:root` di calm.css menimpa token yang dulu "dihasilkan dari website"**: bila `globals.css` website sudah memakai palet yang sama, regenerasi `tokens.css` dengan `tools/ui-verify/token-parity.mjs` lalu hapus blok itu.
- Shell baru: title bar (W · Workspace · Terhubung · − ×), sidebar sage dengan kartu workspace, grup "Workspace" (Beranda, Tugas, Notifikasi + badge) dan "Focus & Productivity" (Overview, Focus Workspace, Work History, Time Spreadsheet, Insights, Preferences), chip pengguna di bawah → Pengaturan. Top bar lama dihapus.
- Beranda: 4 angka (Selesai minggu ini dihitung dari 50 tugas selesai terakhir yang `updated_at`-nya minggu ini — API belum punya penghitung), banner timer berjalan → Focus, My Tasks, Upcoming Deadline, Notifikasi terbaru.
- Tugas: tab My Tasks/Semua (Leader/Management), pencarian, chip filter (Semua = semua status kecuali dibatalkan), baris lengkap. Detail Tugas: 2 kolom, menu Ubah status, Kirim untuk review, Detail, "Waktu tercatat hari ini" (dari sesi timer bertanda tugas itu). Buat Tugas: 2 kolom, prioritas segmented, chip PIC; **deadline kini dibaca sebagai WIB (+07:00)** sesuai labelnya.
- Notifikasi dikelompokkan Baru/Sebelumnya (ikon lonceng, bukan inisial: payload belum membawa nama pelaku). Pengaturan 2 kolom sesuai desain; pengaturan island lengkap dan troubleshooting ada di "Pengaturan lanjutan".
- Menu Overview, Work History, Time Spreadsheet, Insights, Preferences menampilkan layar "menyusul".
**Verifikasi:** `tsc` strict lolos dengan stub tipe React/Tauri (lemah: banyak `any`); tes `format` baru (ago, inThisWeek) dan `timefmt` lolos lewat shim. Belum: `npm install`, build Vite/Tailwind, tampilan visual, Rust.

---
## Timer Focus — tahap 1 (terbaru)
Ditambah: layar **Focus Workspace** (`src/screens/focus.tsx`, menu "Focus & Productivity"), klien API (`src/lib/time.ts`), helper murni + tes (`src/lib/timefmt.ts`, `timefmt.test.ts`), dan heartbeat/idle guard di Rust (`src-tauri/src/timer.rs`, dependensi `windows-sys` khusus Windows). Kontrak: `CONTRACT.md` bagian "Timer Focus".
Fungsi: mulai/ganti aktivitas, Jeda, Istirahat ↔ Kembali bekerja, Selesai, sesi hari ini (bar + daftar), notifikasi sesi ditutup otomatis (+ Lanjutkan), dan "Jeda sejak HH.MM" setelah kembali dari idle ≥ 5 menit.
**Belum:** route web `/api/desktop/time/*` (lihat CONTRACT; butuh migrasi 0011 yang tidak ikut terunggah), Island/Bubble versi timer, layar Overview, Work History, Time Spreadsheet, Insights, Preferences, Break Reminder.
**Verifikasi jujur:** hanya `timefmt.test.ts` yang dijalankan (5 kasus lolos lewat shim). `npm install`, `tsc`, `cargo check`, dan build Tauri belum dijalankan (sandbox tanpa jaringan); `GetLastInputInfo` belum diuji di Windows sungguhan.

---
# STATUS — Workspace Desktop

## Tambahan: manajemen tugas di island (terbaru)
Leader/Management kini bisa dari detail tugas: **Edit tugas** (judul, deskripsi, prioritas, deadline WIB, project, PIC), **tambah / ubah nama / hapus item checklist**, **Arsipkan**, dan **Hapus** (konfirmasi 2 langkah). Endpoint web baru: `PATCH/DELETE tasks/:id`, `PUT tasks/:id/assignees`, `POST tasks/:id/archive`, `POST tasks/:id/checklist`, `PUT/DELETE tasks/:id/checklist/:itemId`. Belum dijalankan (hanya `tsc` island lolos). Masih belum ada di island: Kalender, Dokumen, Tim, upload ke Google Drive.

## Samakan fungsi UI dengan team-workspace
Acuan: web app `team-workspace` (statusnya, aturan, dan endpoint). Island kini hanya memakai endpoint yang ada di web.

**Island (`src/island/*`)**
- **Tugas:** tab waktu sama dengan web "Tugas Saya" — Hari ini · Minggu ini · Nanti · Semua aktif · Selesai (WIB, `tugas.ts` = salinan aturan `src/lib/tugas.ts` web, ada tesnya) + 4 angka ringkasan (Aktif / Terlambat / Perlu revisi / Menunggu review). Area "Dikerjakan" (seret kartu / ▶ Mulai) tetap. Leader/Management: filter Tugas saya · Semua tugas (chip status) · Perlu review.
- **Detail:** checklist bisa dicentang, komentar (tulis + daftar, Ctrl+Enter), ubah status manual (To do / Dikerjakan / Batalkan dengan konfirmasi 2 langkah) untuk Leader/Management, "Buka Revisi" (Leader, hasil sendiri), review Setujui / Minta revisi, tombol "Mulai Kerjakan / Kerjakan Revisi / Kirim untuk Review / Kirim Ulang". Peringatan Spreadsheet dari server ditampilkan.
- **Tugas Baru:** hanya Leader/Management (tab disembunyikan untuk Member, sama dengan web). Form = "Buat tugas" web: judul, deskripsi, checklist, prioritas, deadline WIB, project, PIC lebih dari satu, kartu **Simpan ke Spreadsheet** (spreadsheet → tab → tabel + pratinjau kolom). Setelah tersimpan, detail tugas dibuka.
- **Aktivitas:** data/kalimat sama dengan halaman Activity web; filter Dibuat / Status / Submission / Review / Komentar / Diubah.
- **Dihapus karena tidak ada di web:** pengajuan tugas oleh anggota (`pending_approval`, persetujuan), folder Google Drive bebas di form dan di "Kirim ke", lampiran referensi saat membuat tugas. "Kirim file dari island" kini hanya ke tugas (Dikerjakan / Revisi).
- Label status disamakan dengan web (Belum mulai, To do, Dikerjakan, Direview, Revisi, Selesai).

**Web (`team-workspace`, `src/app/api/desktop/`)**: baru `activities`, `sheets`, `sheets/preview`; `POST tasks` menerima `sheet`; ringkasan tugas membawa `progress`/`updated_at`. Lihat `CONTRACT.md`.

**Belum / catatan jujur**
- Belum diuji: `npm install`, `cargo check`, build Tauri, dan route web belum dijalankan (sandbox tanpa jaringan). Yang sudah lolos: `tsc` strict untuk `src/island` + `bubble.ts` (dengan stub Tauri) dan tes `tugas.test.ts` (4 kasus).
- Panel React (Buka Aplikasi) tidak diubah; form "Buat task"-nya sudah mirip web.
- Belum ada di island (ada di web): kalender, dokumen, tim, upload ke Google Drive (desktop tetap ke Supabase Storage maks 10 MB), Tutorial.
- `src-tauri` masih punya parameter `folder_id` di `upload_file` (tidak dipakai lagi).

---
## Perbaikan glitch "loncat saat klik" (terbaru)
Penyebab yang ditemukan di kode:
- Setiap klik me-render ulang layar island dan `.cx-pane` memutar ulang animasi fade/slide (+ blur) → berkedip.
- `ResizeObserver` bereaksi juga pada perubahan *lebar* akibat resize/transisi island sendiri → mengukur ulang di tengah animasi.
- `center.size()` dan `measure()` mengubah lebar/tinggi elemen island sementara (transition none) lalu mengembalikannya ke nilai di tengah transisi → transisi terputus/lompat.
- `.btn:hover` dan kartu tugas memakai `translateY(-1px)` → di tepi bawah tombol/kartu, hover hilang-muncul (berkedip) dan klik terasa meloncat.
Perubahan: animasi layar hanya saat layar benar-benar berganti (dilepas saat `animationend`), blur dihapus; observer hanya bereaksi pada perubahan tinggi nyata (≥8 px) dengan jeda 160 ms; pengukuran memakai lebar target pada pane saja tanpa menyentuh elemen island; hysteresis tinggi 10→12 px; transform hover dihapus (diganti border/bayangan).
Belum diuji di Tauri/WebKitGTK sungguhan (hanya typecheck). Mohon dicoba dan laporkan bila masih ada lompatan.

## PRD v2.0 — Dynamic Island Task Control Center (update terbaru)
**Arah:** klik island hanya memperbesar panel (FR-003); aplikasi utama (panel 1040×720 lama) hanya dibuka lewat tombol **Buka Aplikasi** (FR-004).

## Island dikunci (perubahan terbaru)
- Posisi **tetap di tengah atas** monitor utama, tidak bisa digeser (drag dan posisi tersimpan dihapus; `island_resize` selalu memusatkan jendela dan menempelkannya ke tepi atas).
- Warna **hitam** (#000) untuk kapsul, pratinjau, dan panel.
- Perbaikan island terpotong saat hover: lebar pratinjau kini eksplisit (584 px) alih-alih `max-content` pada grid, yang terukur terlalu sempit di WebKitGTK. Tooltip bawaan (`title`) yang menutupi island dihapus.

## Acuan Ripple (Dynamic Island) — yang diadopsi
Ripple (Electron, MIT) dipakai sebagai acuan perilaku dan tampilan; kodenya ditulis ulang untuk Tauri, tidak disalin.
- Pemetaan mode: Still = kapsul compact · Quick = pratinjau hover · Large = panel 3 tab (klik).
- **Ukuran panel mengikuti isi tab** (lebar 540 px untuk detail/form/aktivitas, tinggi mengikuti konten, dibatasi setelan dan monitor) lewat `ResizeObserver`.
- **Geser antar tab** dengan animasi slide + blur-in searah: tombol panah (di luar kolom teks), wheel/trackpad horizontal, atau klik tab.
- **Animasi pegas ringan** (overshoot kecil) pada lebar/tinggi/radius, skala 1.03 saat hover.
- **Alert pill 5 detik** di mode compact saat ada notifikasi baru atau tugas baru terlambat (rim biru/merah); rim merah permanen selama ada tugas terlambat.
- **Mode stealth** (kapsul transparan saat idle) di Pengaturan → Island. Warna island sekarang **hitam** (tema Glass dihapus).
- Tidak diadopsi: jendela layar penuh dengan click-through (island kita memakai jendela kecil yang di-resize, lebih ringan RAM), Notch mode macOS, widget media/cuaca/AI/clipboard.

Sudah ditulis:
- **Island expanded 3 tab** (`src/island/center.ts`, vanilla TS, tanpa React): Tugas · Tugas Baru · Aktivitas. Panel dibangun sekali dan dipasang ulang, jadi draf form dan lampiran tetap ada setelah diciutkan.
- **Tugas:** daftar + area *Sedang Dikerjakan*. Kartu diseret (pointer events, bukan HTML5 DnD) ke area itu → `PATCH tasks/:id/status {to:'in_progress'}`; waktu mulai dicatat server. Tombol "▶ Mulai" sebagai alternatif keyboard. Kartu menampilkan judul, pemberi tugas, PIC, deadline, urgensi, status (teks + ikon + warna), progress.
- **Detail tugas** + **Selesaikan Tugas**: drag-drop file / pilih file / tempel link (Ctrl+V), daftar lampiran sebelum kirim, dialog konfirmasi, upload berurutan dengan progress dan retry tanpa upload ulang. Status baru berubah (di server) hanya setelah `POST submissions` sukses; kegagalan menampilkan error tanpa mengubah status.
- **Review (ketua):** filter *Perlu review* / *Pengajuan*; Setujui / Minta revisi (feedback wajib) / Setujui atau Tolak pengajuan anggota.
- **Tugas Baru:** judul, deskripsi, PIC, deadline, urgensi, folder Drive (pilih / buat baru), lampiran. Ketua → `assigned`; anggota → `pending_approval`.
- **Aktivitas:** timeline workspace, filter jenis, pagination "Muat lebih banyak", klik baris membuka detail tugas.
- **Pengaturan tampilan (FR-031..037):** mode Dynamic Island / Floating Bubble (tombol bulat 52 px), selalu di atas, ciut otomatis + jeda, lebar/tinggi expanded, transparansi. Disimpan di `settings.json` lokal (persisten).
- **Ciut:** tombol collapse, Esc (mundur dulu dari detail/submit), klik di luar (window blur), auto-collapse saat kursor menjauh. Tidak menciut saat drag/upload/simpan/dialog file, dan tidak di layar *Selesaikan Tugas* / *Tugas Baru* (pengguna mungkin sedang mengambil file dari jendela lain).
- **Rust:** `IslandCfg` + `sanitize()`, `island_focus`, `island_place`, `check_files` (validasi file drop tanpa membuka panel), `island_resize` dijepit ke monitor (maks ~900×720), `pick_file` menurunkan always-on-top island sementara, `upload-progress` kini global.
- **Kontrak & SQL:** `CONTRACT.md` (bagian "PRD v2.0 additions") dan `docs/backend/prd-v2.sql`.

**Belum / perlu dikerjakan di web app (backend):** enum `pending_approval`, `POST tasks` untuk anggota, `tasks/:id/approval`, `tasks/:id/references`, `GET activities`, `GET/POST drive/folders` (integrasi Google Drive API di server), `GET meta` untuk anggota, field `created_by`/`progress`/`drive_folder`. Sebelum itu ada, tab terkait menampilkan pesan error yang jelas.

**Keterbatasan yang diketahui:**
- Ukuran *compact* belum bisa diatur (FR-033 hanya sisi expanded).
- Lampiran pendukung di Tugas Baru diunggah setelah tugas dibuat; bila sebagian gagal, tugas tetap tersimpan dan hanya muncul peringatan (belum ada layar tambah lampiran ulang).
- Folder Drive hanya ditampilkan namanya (tidak ada tombol buka tautan).
- Pratinjau lampiran berupa daftar (nama, ukuran), belum thumbnail.
- Tabel `desktop_preferences` tidak dibuat: preferensi lokal.
- Island expanded tidak dites di DPI/multi-monitor nyata.

**Verifikasi:** `tsc` strict (stub tipe Tauri/React) lolos untuk island + bubble; island diuji di Chromium dengan Tauri di-mock (tab, drag kartu → PATCH terkirim, submit 2 file, Esc, screenshot). **Rust belum dikompilasi** (sandbox tanpa crate); jalankan `cargo check` dan `npm run typecheck` di mesinmu.

---
# Riwayat sebelumnya (PRD v1: Adaptive Dynamic Island & Workspace UI/UX)

Basis: arsip "Full UI Design Pass" (sidebar, title bar, panel 1040×720) + implementasi fungsional PRD di bawah.

## Sudah ditulis di source
**Window (FR-01, FR-02)**
- Minimize = hide saja (WebView & sesi tetap hidup); Close = simpan geometri lalu destroy; klik island/shortcut/tray menyembunyikan atau memulihkan panel.
- Panel bisa dipindah (drag header) dan di-resize (min 480×560); izin `start-dragging` / `start-resize-dragging` ditambahkan di `capabilities/default.json`.
- Geometri persisten (posisi, ukuran, nama monitor) di `settings.window`; divalidasi saat restore (monitor hilang / di luar layar → dipusatkan di monitor utama, ukuran dijepit ke monitor).
- Smart Snap kiri/kanan/atas/bawah + sudut (ambang 24 px logis), diterapkan saat panel dilepas; petunjuk tepi (`SnapIndicator`) tampil saat drag lewat event `snap-hint`. Bisa dimatikan di Pengaturan → Island.

**Dynamic Island (FR-03..FR-08)**
- Kapsul adaptif: jam lokal (update per menit, tanpa API), indikator task (hijau / oranye bila overdue) dan notifikasi (merah, terpisah), titik offline, ikon kunci.
- Auto / Always Compact; Expanded saat hover (atau klik kanan = sematkan, fokus keyboard): Aktif / Terlambat / Review / Revisi, deadline terdekat (hanya waktu, tanpa judul task), notifikasi, waktu update terakhir.
- Island menyesuaikan ukuran jendela (`island_resize`), tumbuh dari tengah; animasi grow/shrink; hormati `prefers-reduced-motion` dan setelan Animasi.
- Posisi island disimpan (dinormalisasi supaya tidak bergeser saat melebar). Default: tengah-atas monitor utama.
- Poller 60 dtk kini juga memperbarui statistik task (`/me`) dan deadline terdekat (satu request tambahan hanya jika ada task aktif); last-known state dipertahankan saat offline.
- Setelan: `settings.island` (behavior, show_clock, show_task_indicator, show_notification_count, animation_enabled, expand_on_hover, clock_24h), digabung dengan deep-merge yang sudah ada; tab "Island" di Pengaturan.

## Redesain island mengikuti desain Figma (kaca abu-abu)
- Kompak: ikon jam | jam | titik status (hijau = tidak ada task aktif, oranye = ada task aktif, merah = ada overdue) + badge notifikasi biru terpisah. Mode Auto menambah label "N task" / "N terlambat".
- Expanded (hover / klik kanan untuk menyematkan / fokus keyboard / saat file diseret ke island): kolom jam + tanggal | chip Dashboard·Task·Notifikasi, ringkasan "N Task Aktif", "N Terlambat • N Review • N Revisi", avatar inisial anggota di task aktif (+N) dan deadline terdekat | tombol buka (↗) dan area drop file.
- Area drop: seret file ke island (atau klik area untuk memilih file). File divalidasi di Rust (tipe dan 10 MB, sama seperti pick_file), panel terbuka di Task, banner muncul, lalu Submit Work otomatis terisi file/tautan tersebut. Tautan: tempel (Ctrl+V) saat island fokus; drag-drop tautan dari browser tidak didukung handler drag-drop native Tauri.
- Avatar hanya inisial (maks 3) dari assignee task aktif milik user; nama lengkap dan judul task tidak dikirim ke island.
- Efek kaca: window transparan tidak bisa mem-blur desktop, jadi "kaca" dibuat dengan gradien abu-abu translusen + rim putih.

## Application Password -> PIN
- Kunci lokal aplikasi sekarang berupa **PIN 4-8 angka** (disarankan 6). Validasi PIN baru ada di Rust (`security::validate_new_password`, otoritatif) dan di `src/lib/pin.ts` (umpan balik instan): hanya angka, 4-8 digit, menolak angka berulang (0000) dan berurutan (1234/4321).
- Rate-limit/lockout yang sudah ada (argon2id + penguncian bertahap, persisten) tetap dipakai untuk PIN. PIN lebih pendek dari password, jadi jangan melonggarkan lockout.
- **Migrasi:** pengguna lama masih bisa membuka kunci dengan password lama (kolom unlock menerima karakter apa pun); setelah itu ubah ke PIN di Pengaturan -> Keamanan. Setup baru, ganti, dan reset via Recovery Code wajib PIN.
- Password login server Workspace (tab Password di login) TIDAK berubah.

## Bentuk jendela
- Layar auth: kartu melayang di jendela transparan (margin 20 px untuk bayangan); jendela baru ditampilkan setelah tinggi kartu diukur (fallback 700 ms), jadi tidak ada persegi kosong / ukuran loncat.
- Ukuran default panel menyesuaikan layar kecil (maks 90% lebar dan 76% tinggi monitor, menyisakan 72 px untuk dock/taskbar) - mis. 1366x768.
- Island: margin jendela diperlebar dan diukur ulang setelah font dimuat supaya tidak terpotong.

## Status verifikasi (jujur)
- **TypeScript:** `tsc --noEmit` dengan opsi project (strict, noUnusedLocals, noUnusedParameters) lolos 0 error. Dijalankan di sandbox dengan stub tipe React/Tauri (tanpa `@types/react` asli), jadi jalankan `npm run typecheck` sungguhan di mesinmu.
- **Rust:** tidak bisa dikompilasi di sandbox (tanpa Cargo). Seluruh kode kecuali beberapa baris edit terakhir sudah terkompilasi di mesinmu lewat `tauri dev`; edit terakhir dibaca ulang manual. Jalankan `cargo check`.
- **Belum dijalankan** end-to-end di sandbox: Vite build, Tailwind, Tauri build, perilaku jendela (snap, geometri, fit auth), drop file. Gunakan checklist di BUILD.md.

## Risiko / keterbatasan yang diketahui
1. Smart Snap memakai seluruh area monitor (belum mengurangi taskbar/panel).
2. Resize panel tanpa dekorasi bergantung pada WM (X11/Wayland); uji.
3. Drag-drop tautan dari browser tidak didukung handler drag-drop native Tauri (tempel Ctrl+V sebagai gantinya).
4. Efek "kaca" island adalah tiruan (jendela transparan tidak bisa mem-blur desktop).
5. `crate-type` library diubah ke `["rlib"]` (hemat disk/waktu; cukup untuk desktop). Kembalikan ke `["staticlib","cdylib","rlib"]` bila nanti menargetkan mobile.
6. Belum: kartu task interaktif di island, autostart, Google OAuth.

## Perbaikan terpotong & bergerak (island)
- Easing tanpa overshoot, hover scale dihapus (penyebab island "bergerak" saat diklik).
- Jendela tidak pernah mengecil sebelum animasi kapsul selesai; hanya satu resize per perubahan (tidak ada terpotong saat transisi).
- Perubahan tinggi kecil (<30px) saat konten memuat diabaikan; ResizeObserver di-debounce 120ms.
- Diuji hanya di Chromium (mock); WebKitGTK & Rust belum diuji/dikompilasi.
- Akar terpotong (screenshot Mint): jendela island `resizable(false)` → GTK mengunci ukuran & mengabaikan `set_size`, jadi kapsul melebar tapi jendela tetap ±175px. Sekarang `resizable(true)` + min/max size di-reset setiap resize.

## Round 3 (Redesign v2 — status, upload tujuan, Quick Menu, PIN & Workspace)

Done
- Island: idle capsule (icon · "N task aktif" · "x terlambat • y direview"), 8 status pills (deadline dekat, terlambat, menunggu review, revisi diminta, submission terkirim, tugas baru, disetujui, leader perlu review). Auto-return to idle after 4 s (hover pauses); terlambat and revisi stay until closed.
- Hover preview: tabs Dashboard / Task / Notifikasi are real tabs now (Task shows status badges), Online/Offline pill, drop zone. Light and dark follow Settings → theme.
- Drop / pick / paste → "Kirim file dari island": file cards, Kirim ke Tugas | Folder Drive, Drive path row, progress / berhasil / gagal cards with Retry; upload and error pills when the center is collapsed.
- Floating bubble: orb with red badge, Quick Menu (Tugas Saya, Kalender, Notifikasi, Files, Pengaturan, Lainnya → Media, Notes, Quick Tools), mini player (local audio, blob URLs, no extra Rust).
- Task center re-skinned onto the v2 tokens (it was still Sage Organic); capsule.css / tokens.css are now actually wired in (they were orphaned before).
- Auth: landscape shell, 6-box PIN (keyboard only), wrong / locked states with countdown, workspace picker. See CONTRACT.md addendum.

Not verified (no Rust toolchain crates / node_modules in the build sandbox)
- `cargo check`, `npm run build`, `npm test` were not run. TypeScript was typechecked with stubs, pill logic unit-tested with a shim, UI rendered in Chromium with mocked Tauri.
- Real window behaviour on Linux Mint (always-on-top, click-through margins, fit_auth height).

Known gaps
- The bubble orb is pinned (no free dragging / edge snapping yet) — needs a Rust `bubble_move` command.
- "Masuk ulang dengan OTP" is shipped as "Lupa PIN?" (Recovery Code): OTP bypass of the local PIN needs a backend decision.
- `show_clock` setting no longer affects the idle capsule (the new design has no clock there); the clock lives in the hover preview and center.
- Old `bubble.test.ts` removed (it tested the previous bubble.ts internals); replaced by `src/island/pills.test.ts`.
