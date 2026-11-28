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

## Belum / perlu diverifikasi
1. **Belum ada yang dikompilasi.** Sandbox tanpa jaringan/Cargo: hanya cek sintaks TS (transpile) dan keseimbangan kurung Rust. Jalankan `npm ci && npm run build && cargo check --manifest-path src-tauri/Cargo.toml`.
2. Risiko kompilasi Rust: `tauri::Monitor` / `Monitor::name()`, `WebviewWindow::emit_to`, tipe `PhysicalSize` pada `set_size`.
3. Smart Snap memakai seluruh area monitor, belum mengurangi taskbar/panel (Tauri belum dipakai untuk work-area). Panel bisa menempel di bawah taskbar.
4. Resize panel tanpa dekorasi: dasarnya `resizable(true)`; di Linux/Wayland tepi resize bisa tidak responsif → uji; cadangan: handle `startResizeDragging`.
5. Uji multi-monitor, scaling berbeda, dan Linux (X11/Wayland) vs Windows.
6. Belum: kartu task interaktif di island, shortcut/pengaturan "Position" numerik, Google OAuth, autostart (sama seperti sebelumnya).
