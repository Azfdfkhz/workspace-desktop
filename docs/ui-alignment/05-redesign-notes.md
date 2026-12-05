# 5–7. Redesigned screens, Dynamic Island, Floating Bubble

Before/after images for every item below are in [`screens/`](screens/) (left = original build, right = new build, same mock data).

## Principles applied
Audit first; tokens extracted not invented; real data and handlers kept; no backend/IPC/Rust change; Dynamic Island and Floating Bubble remain two independent modes of the same `bubble.html` window exactly as before (`display_mode` setting) — they were **not** merged.

## Main window
**Shell** — canvas background, floating rounded sidebar (brand "T", workspace card, *Utama* / *Workspace* sections, profile footer), website-style TopBar. Icon rail ≤ 820px. Frameless-window behaviour preserved (drag regions on TopBar and page headers, minimize/close).

**Dashboard** (was "Beranda") — gradient hero with time-of-day greeting (WIB) and *Up next*, four stat tiles (`Tugas aktif`, `Menunggu review`, `Butuh revisi`, `Terlambat`, all from the existing `me.stats`), task list in website `TaskRow` form, *Notifikasi terbaru* card (side column ≥1280px, below otherwise).

**Tugas** — "Tugas Saya"/"Semua Tugas" header, scope pills, search, status pills (website labels), `TaskRow` list, load-more.

**Task detail** — title as page header, primary action (`Kirim hasil` / `Kirim untuk review` / `Kirim ulang`, chosen by role and status like the website) in the header, progress stepper, review/status/checklist/references/submission/comments as rounded sections.

**Create task / Submit work / Notifications / Settings** — website form inputs and sections, dashed upload area, unread-highlight cards, underline tabs, switch rows, 3 theme preview cards.

**Auth** (lock, login, setup, workspace picker) — same window and flows; card, brand panel (hero gradient + `HeroArt`), PIN boxes, CTA and tabs restyled with tokens; brand "T".

## Dynamic Island
Capsule uses the website's dark surface/ink (always dark, both themes). Peek and Task Control Center use the website `surface` in light and dark, `rounded-[32px]/[28px]`, pill tabs (`sunken` → `primary-soft`), website `btn`/`input`/status badges (soft fill + dot), red notification counts, tinted avatar discs, "T" mark. Poppins is wider than Inter, so the idle pill's max width was raised (a regression found and fixed during verification).

## Floating Bubble
Orb in `primary-deep` (`primary` in dark) with the status dot and count badge ringed by the surface colour; quick menu as a `rounded-[28px]` card with `sunken` tiles and website accent colours; sub-menus (More, Tools, Notes, Media) restyled the same way.

## Intentional behaviour / IA changes (everything else is identical — see [06](06-regression-results.md))
1. Sidebar labels follow the website: Beranda → **Dashboard**, Task → **Tugas**.
2. **Notifikasi moved** from the sidebar to the TopBar bell (website pattern); the unread number stays, as a badge.
3. Home's bottom button bar was removed: *Buat Task* → TopBar `+ Buat tugas` (leader/management only, as before); *My Tasks* → "Lihat semua"/sidebar; *Buka Web* and the sidebar help card's *Pusat bantuan* (same `openWeb()` call) → sidebar footer "Buka di web" icon. The "＋ Baru" button on the task list was removed (TopBar has it).
4. Stat tiles: 3 → 4 (adds *Menunggu review* / *Butuh revisi* for both roles) using existing stats.
5. *Up next* shows the next two **non-overdue** deadlines (website logic); before it showed the first task with any due date.
6. Status/priority wording follows the website (e.g. "Sedang Dikerjakan" → "Dikerjakan", "Menunggu Review" → "Direview"); island status badge tones now match the website (in-progress green, to-do neutral). Row due dates use the website's WIB `dueLabel`.
7. Theme control: `<select>` → 3 preview cards (same `save_settings {theme}` call); checkboxes → switches (still real checkboxes).
8. Task-detail primary action moved from a full-width bottom button into the header; label changed as above. The island→app drop banner text now says "Kirim hasil".
