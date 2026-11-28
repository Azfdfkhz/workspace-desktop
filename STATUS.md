# STATUS — Workspace Desktop (PRD: Adaptive Dynamic Island & Workspace UI/UX)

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
