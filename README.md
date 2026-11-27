# Workspace Desktop (Tauri 2 + React + TypeScript)

Pendamping desktop untuk Team Workspace: floating bubble + mini dashboard. Backend = website yang sama (`/api/desktop/*`), tanpa service-role key.
Lihat `CONTRACT.md` (API & IPC), `STATUS.md` (apa yang sudah/belum).

## Prasyarat
- Node 20+, Rust stable 1.77+.
- Linux (Mint/Ubuntu): `sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev build-essential libssl-dev`
- Windows: WebView2 (bawaan Win 10/11) + MSVC Build Tools.

## Build installer Windows 10/11 (.exe)
Cara A (lokal): pasang Node LTS, Rust (rustup) dan MSVC Build Tools, lalu di PowerShell:
`powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1 -ServerUrl https://domain-workspace-anda`
Hasil: `src-tauri\target\release\bundle\nsis\Workspace_0.1.0_x64-setup.exe` (instal per-pengguna, tanpa admin; WebView2 diunduh otomatis bila belum ada).
Cara B (tanpa pasang apa pun): taruh folder ini di repo GitHub, buka tab Actions → "Build Windows installer" → Run workflow, unduh artifact `.exe`.
Catatan: `-ServerUrl` hanya mengisi default di wizard. Agar dipakai di PC lain, website harus ter-deploy (HTTPS); `localhost` hanya bekerja di PC yang sama.

## Menjalankan
1. Terapkan patch backend: folder `team-workspace-main/` di zip ini sudah berisi `src/app/api/desktop`, `src/lib/desktop`, perubahan `src/middleware.ts`. Jalankan website seperti biasa (`npm i && npm run dev`).
2. Di folder ini: `npm install` lalu `npm run tauri:dev`. Build rilis: `npm run tauri:build`.
3. Pertama kali: wizard meminta URL server (mis. `http://localhost:3000` atau domain HTTPS), Application Password, recovery code, shortcut, lalu login Workspace (OTP email / password).

## Desain hemat RAM
- Window `bubble` = halaman vanilla TS (tanpa React), satu-satunya yang hidup saat idle.
- Window `panel` (React) dibuat saat dibuka dan di-destroy saat ditutup/Esc.
- Semua HTTP & token di Rust (tanpa supabase-js di WebView); polling notifikasi 60 dtk di Rust, backoff saat offline.
- Release profile: opt-level `s`, LTO, panic=abort, strip. Tanpa library UI/router/state tambahan.
