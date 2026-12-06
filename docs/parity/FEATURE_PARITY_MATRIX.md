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
| Tasks: create | PART, UNVER | panel lacks Sheet link card (island has it) |
| Tasks: detail, checklist toggle, comments, status, submit, review | IMPL, UNVER | `tasks.tsx` |
| **Tasks: edit, PIC, archive, delete, checklist add/rename/delete (panel)** | **IMPL (Wave A), UNVER** | `screens/taskmanage.tsx`, Leader/Management only in UI; server decides. Same endpoints/bodies as island |
| Submission / review history | PART | only latest shown (BLOCKED, §3) |
| Projects | BLOCKED | only `meta.projects` (id, name); §4 |
| **Calendar** | **PART (Wave A), UNVER** | `screens/calendar.tsx`: deadlines only, WIB, month grid, day list, My/All. Paginates `GET tasks` (≤10 pages × 50) because no date-range filter is documented; start dates not shown |
| Documents, folders, viewers, Input & Output, permissions | BLOCKED | §5 |
| Google Drive upload | IMPL, UNVER | resumable, no size cap. Supabase fallback keeps 10 MB cap; confirm `pick_file` does not cap Drive uploads |
| Notifications (list, read, read-all, OS notification) | IMPL, UNVER | |
| **Activity (panel)** | **IMPL (Wave A), UNVER** | `screens/activity.tsx`, filters + cursor paging, opens task |
| Team (members, roles, invites, suspend, transfer) | BLOCKED | §6 |
| Settings: theme, shortcuts, island/bubble, PIN, diagnostics | IMPL, UNVER | |
| Settings: web-synced (workspace, account, notifications, Drive status) | BLOCKED | §7 |
| Focus Workspace, idle prompt, heartbeat | IMPL, UNVER | Linux/macOS idle uses external tools |
| Overview | DESIGN + BLOCKED | design PNG exists; data source undocumented (§8) |
| Work History | BLOCKED | `timer/sessions` is documented as today only (§8) |
| Time Spreadsheet | BLOCKED | §8 |
| Insights | BLOCKED | §8 |
| Preferences (Calm) | BLOCKED | §7 |
| Break Reminder | DESIGN | design PNGs exist; current idle prompt is a different feature. Not started |
| Dynamic Island, Floating Bubble | IMPL, UNVER | preserved; not touched in Wave A |
| Offline / expired-session states | PART | |

## Wave A change list
New: `screens/activity.tsx`, `screens/calendar.tsx`, `screens/taskmanage.tsx`, `components/WorkspaceSwitcher.tsx`.
Edited: `App.tsx` (nav entries Kalender/Aktivitas, switcher), `screens/tasks.tsx` (ManageCard in detail aside), `lib/ipc.ts` (View union), `island/model.ts` (`api.tasks` gets the documented `offset`).
No Rust changes, no new endpoints.
