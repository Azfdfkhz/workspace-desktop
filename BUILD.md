# Build & rilis — Workspace Desktop (Linux Mint / Ubuntu)

## 1. Prasyarat (sekali saja)
```bash
sudo apt update
sudo apt install -y libdbus-1-dev build-essential curl wget file pkg-config libssl-dev libxdo-dev \
  libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev
# Node 20+ dan Rust stable (rustup) harus terpasang.
```
Ruang disk: sisakan minimal **8 GB** bebas (folder `src-tauri/target` bisa 3–8 GB). Kalau disk sempit:
`cargo clean --manifest-path src-tauri/Cargo.toml` atau `export CARGO_TARGET_DIR=/disk-lain/workspace-target`.

## 2. Verifikasi sebelum build (urutan penting)
```bash
npm ci
npm run typecheck                                   # sama dengan yang dijalankan `npm run build`; harus 0 error
cargo check --manifest-path src-tauri/Cargo.toml    # harus tanpa error
cargo clippy --manifest-path src-tauri/Cargo.toml   # opsional
```
> `npm run build` menjalankan `tsc --noEmit` (strict, noUnusedLocals). Mode `dev` TIDAK mengecek tipe,
> jadi error tipe baru ketahuan saat build rilis. Jalankan `typecheck` setiap selesai mengedit.

## 3. Build
```bash
npm run tauri:build -- --bundles deb          # paket .deb  (src-tauri/target/release/bundle/deb)
npm run tauri:build -- --bundles appimage     # AppImage (butuh unduh linuxdeploy → perlu internet)
npm run tauri:build -- --no-bundle            # hanya binary: src-tauri/target/release/workspace-desktop
```
Target `nsis` hanya untuk Windows (diabaikan di Linux). Untuk Windows build di mesin Windows: `npm run tauri:build -- --bundles nsis`.

## 4. Checklist uji manual (jalankan `npm run tauri:dev` atau binary rilis)
| # | Uji | Hasil yang benar |
|---|-----|------------------|
| 1 | Buka app dengan kondisi terkunci / login | Jendela auth kecil dan pas dengan kartu (±400 px tinggi), tidak ada area kosong besar |
| 1b | Setup baru / Pengaturan → Keamanan → Ubah PIN | PIN hanya menerima angka 4–8; `0000`, `1111`, `1234`, `4321` ditolak; salah 5× = dikunci sementara |
| 1c | Layar kunci | Kolom PIN bergaya titik-titik, tombol Buka kunci; kartu melayang tanpa persegi abu-abu di belakangnya |
| 2 | Login, buka dashboard | Panel 1040×720 (atau lebih kecil di layar kecil) tampil dengan sidebar |
| 3 | Minimize (−) lalu klik island | Panel kembali di halaman yang sama, tanpa login ulang |
| 4 | Close (×) lalu buka lagi | Panel muncul di posisi & ukuran terakhir |
| 5 | Seret panel ke dekat tepi layar | Garis tepi menyala, panel menempel saat dilepas; seret lagi bisa lepas |
| 6 | Ubah ukuran panel dari tepi | Bisa (min 480×560); tersimpan setelah ditutup |
| 7 | Island idle | Kapsul kecil: ikon jam, jam, titik hijau |
| 8 | Ada task aktif / overdue / notifikasi | Titik oranye / merah, badge biru notifikasi terpisah |
| 9 | Kursor di atas island | Melebar penuh tanpa terpotong; kembali ringkas saat kursor pergi |
| 10 | Seret file .pdf ke island | Panel terbuka di Task + banner; Submit Work terisi file itu |
| 11 | Pengaturan → Island | Semua saklar langsung mengubah island |
| 12 | Cabut monitor kedua / ubah resolusi lalu buka panel | Panel tetap terlihat di layar |

## 5. Masalah umum
- **`No space left on device`** → lihat poin disk di atas.
- **Tampilan lama muncul** → instance lama masih jalan (single-instance): `pkill -f workspace-desktop`.
- **Jendela login masih terlalu tinggi** → jalankan `npm run tauri:dev`, buka layar login, salin baris `[fit_auth] ...` dari terminal.
- **`@apply ... circular dependency`** → jangan taruh kelas utility (`.gap-2`, dst.) di selector CSS custom; pakai `[class~="gap-2"]`.

## Build Windows lewat GitHub (tanpa mesin Windows)
1. Buat repo GitHub (boleh private), lalu push seluruh isi proyek ini (folder `.github/` ikut).
   ```
   git init && git add . && git commit -m "workspace desktop"
   git branch -M main
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```
2. (Opsional) Settings → Secrets and variables → Actions → tab **Variables** → tambah `WORKSPACE_SERVER_URL` = URL web app Anda.
3. Buka tab **Actions** → **Build Windows installer** → **Run workflow**. (Atau `git tag v0.1.0 && git push origin v0.1.0`.)
4. Tunggu ±8–15 menit (build pertama paling lama). Setelah hijau, buka run-nya → bagian **Artifacts** → unduh `Workspace-windows-installer` (zip berisi `Workspace_0.1.0_x64-setup.exe`).
5. Jalankan installer (mode per-user, tanpa admin). WebView2 diunduh otomatis bila belum ada (Windows 10/11 biasanya sudah).

Jika merah: buka langkah **Cek kompilasi Rust** / **typecheck**, salin error-nya dan kirim ke saya. Windows SmartScreen bisa memperingatkan "unknown publisher" karena installer belum ditandatangani — pilih *More info → Run anyway*.
