# Feature Parity Matrix (updated after Wave A)

Legend: **IMPL** Implemented · **PART** Partially implemented · **MISS** Missing · **BLOCKED** Blocked by API dependency · **DESIGN** Awaiting design reference · **UNVER** Runtime unverified · **VERIFIED** Fully verified.
Nothing is VERIFIED. No `npm install`, full `tsc`, `cargo check`, or Tauri run was possible (no network). Wave A code was checked only with a stub-typed `tsc` (no errors other than stub artefacts) and is UNVER.
"Website" status comes from CONTRACT.md / STATUS.md; the website source was not supplied and is not independently verified.

| Feature | Desktop status | Evidence / gap |
|---|---|---|
| Setup, PIN lock, password + OTP login, remembered session | IMPL, UNVER | `auth.tsx`, `vault.rs`; `Cargo.lock` lacks `keyring`; never compiled in this audit |
| Web-account password recovery | MISS | only local PIN recovery exists; confirm web flow before building |
| Workspace picker after login | IMPL, UNVER | uses `/workspaces`, `/workspaces/select` (not in CONTRACT.md) |
| **In-app workspace switching** | **IMPL (Wave A), UNVER** | `components/WorkspaceSwitcher.tsx`; clears caches and returns to Beranda; same undocumented endpoints |
| Dashboard | PART, UNVER | "Selesai minggu ini" computed client-side from 50 tasks; needs a server counter (BLOCKED, see BLOCKED_API_REQUIREMENTS §1) |
| Tasks: list, search, status filter, My/All | IMPL, UNVER | no priority/project/assignee/overdue filters (BLOCKED: `GET tasks` params undocumented, §2) |
| Tasks: create | IMPL (Wave A2), UNVER | panel now has the Sheet link card (`components/SheetLinkCard.tsx`, `GET sheets`, `GET sheets/preview`, `sheet` on `POST tasks`; `sheet_warning` shown, task kept). Same behaviour as island |
| Tasks: detail, checklist toggle, comments, status, submit, review | IMPL, UNVER | `tasks.tsx` |
| **Tasks: edit, PIC, archive, delete, checklist add/rename/delete (panel)** | **IMPL (Wave A), UNVER** | `screens/taskmanage.tsx`, Leader/Management only in UI; server decides. Same endpoints/bodies as island |
| Submission / review history | PART | only latest shown (BLOCKED, §3) |
| Projects | BLOCKED | only `meta.projects` (id, name); §4 |
| **Calendar** | **PART (Wave A), UNVER** | `screens/calendar.tsx`: deadlines only, WIB, month grid, day list, My/All. Paginates `GET tasks` (≤10 pages × 50) because no date-range filter is documented; start dates not shown |
| Documents, folders, viewers, Input & Output, permissions | BLOCKED | §5 |
| Google Drive upload | IMPL, UNVER | resumable, no size cap. Supabase fallback keeps 10 MB cap (only when Drive is not connected, per CONTRACT). Checked in `commands.rs`: `pick_file` applies no size/type cap; the cap is only in `upload_file` fallback |
| Notifications (list, read, read-all, OS notification) | IMPL, UNVER | |
| **Activity (panel)** | **IMPL (Wave A), UNVER** | `screens/activity.tsx`, filters + cursor paging, opens task |
| Team (members, roles, invites, suspend, transfer) | BLOCKED | §6 |
| Settings: theme, shortcuts, island/bubble, PIN, diagnostics | IMPL, UNVER | |
| Settings: web-synced (workspace, account, notifications, Drive status) | BLOCKED | §7 |
| Focus Workspace, idle prompt, heartbeat | IMPL, UNVER | Linux/macOS idle uses external tools |
| Overview | PART (Wave A2), UNVER | `screens/overview.tsx` from the design sheet "Overview — Desktop": running timer + Jeda + open Focus, today's focus/break/session count, last finished sessions, work reference. Uses only `GET timer` + `GET timer/sessions` (today, WIB). "Aktivitas terakhir" is today only; history range stays BLOCKED (§8) |
| Work History | IMPL (Wave A3), UNVER, **needs website-patch** | `screens/history.tsx`: Hari ini/Minggu ini/Bulan ini/Rentang, search, per-day groups, session detail, delete finished session. Needs `GET timer/history` + `DELETE timer/sessions/:id` (new web routes in `website-patch/`). Not shown: session notes and Aset grouping (no such data in the web model) |
| Time Spreadsheet | IMPL (Wave A3), UNVER, **needs website-patch** | `screens/spreadsheet.tsx`: range, search, sort, group, totals; export = "Salin CSV" (web CSV). No native save yet; no Kolom picker |
| Insights | IMPL (Wave A3), UNVER, **needs website-patch** | `screens/insights.tsx`: Work Patterns, Historical References, same figures as web Insights (computed server-side). Export opens the web route in the browser. Design's "Progress Overview" not built (web has no such section) |
| Preferences (Calm) | BLOCKED | §7 |
| Break Reminder | DESIGN | design PNGs exist; current idle prompt is a different feature. Not started |
| Dynamic Island, Floating Bubble | IMPL, UNVER | preserved; not touched in Wave A |
| Offline / expired-session states | PART | |

## Wave A change list
New: `screens/activity.tsx`, `screens/calendar.tsx`, `screens/taskmanage.tsx`, `components/WorkspaceSwitcher.tsx`.
Edited: `App.tsx` (nav entries Kalender/Aktivitas, switcher), `screens/tasks.tsx` (ManageCard in detail aside), `lib/ipc.ts` (View union), `island/model.ts` (`api.tasks` gets the documented `offset`).
No Rust changes, no new endpoints.

## Wave A2 change list
New: `src/components/SheetLinkCard.tsx`. New: `src/screens/overview.tsx`. Edited: `src/App.tsx` (Overview leaves the "menyusul" list), `src/screens/tasks.tsx` (CreateTask uses the card; blocks submit while the sheet choice is invalid; shows a warning screen if `sheet_warning` returns). No Rust changes, no new endpoints. Syntax-checked only (TypeScript transpile, 0 diagnostics); full `tsc`, tests and Tauri run still not possible here (no `node_modules`, no network).

## Wave A3 change list
New: `src/lib/history.ts` (+`history.test.ts`), `src/components/RangeBar.tsx`, `src/screens/{history,spreadsheet,insights}.tsx`, `website-patch/src/app/api/desktop/timer/history/route.ts`, `website-patch/src/app/api/desktop/timer/sessions/[id]/route.ts`. Edited: `src/App.tsx`, `CONTRACT.md`, `website-patch/README.md`.
The three screens work only after the two web routes are copied into the website repo; until then they show the server error with a retry button (no fake data). Helper functions (WIB week/month, `jam`) were run against assertions with tsx; screens and routes are syntax-checked only.
**Website snapshot finding:** `team-workspace-main_6` has NO `api/desktop/workspaces` or `workspaces/select` route, although the desktop calls them (picker and switcher). The RPCs `my_workspaces()` / `set_active_workspace()` exist (migration 0012). Without the routes the picker is skipped and the switcher shows nothing useful.
