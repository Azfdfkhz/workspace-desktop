# Build installer Workspace Desktop di Windows 10/11. Jalankan di PowerShell dari folder proyek:
#   powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1 -ServerUrl https://workspace.contoh.com
param([string]$ServerUrl = "")
$ErrorActionPreference = "Stop"
function Need($cmd, $hint) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Write-Host "Belum terpasang: $cmd. $hint" -ForegroundColor Red; exit 1 } }
Need node  "Pasang: winget install OpenJS.NodeJS.LTS"
Need cargo "Pasang: winget install Rustlang.Rustup  (lalu buka PowerShell baru)"
if (-not (Test-Path "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe")) {
  Write-Host "Pasang MSVC Build Tools: winget install Microsoft.VisualStudio.2022.BuildTools --override `"--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended`"" -ForegroundColor Yellow }
if ($ServerUrl) { $env:VITE_DEFAULT_SERVER_URL = $ServerUrl }
npm install
npm run tauri:build
Write-Host "`nSelesai. Installer ada di: src-tauri\target\release\bundle\nsis\" -ForegroundColor Green
