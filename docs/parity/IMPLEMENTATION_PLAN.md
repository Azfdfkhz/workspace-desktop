# Implementation Plan

Constraint: PRD forbids inventing endpoints. Work is split by what the documented API already supports.

## Wave A: buildable now on documented endpoints (DONE in code, runtime UNVER: items 1-4; item 5 and 6 not done)
1. Workspace switcher inside the app (needs `workspaces` endpoints documented first).
2. Activity screen in the panel (`GET activities`).
3. Calendar screen from `GET tasks` (month grid, deadlines WIB, click to task detail).
4. Task panel parity with island: edit, archive, delete, assignees, checklist management; extra filters if `GET tasks` supports them.
5. Notification and Dashboard checks; replace client-side weekly stat once a server counter exists.
6. Replace "menyusul" stubs with real screens only where data exists (Focus already done).

## Wave B: blocked on web routes
Projects, Documents + folders + viewer, Team, Work History, Time Spreadsheet, Insights, web-synced Settings, Preferences.
For each: obtain the route list (file listing of `src/app/api/desktop/` or the web handlers) and the matching Calm design, then implement.

## Wave C: verification
`npm ci && npm run typecheck && npm test`, `cargo check`, then real Tauri runs for auth, timer across web/desktop/island/bubble, Drive upload >10 MB, idle prompt. Only then write TEST_REPORT.md and FINAL_PARITY_REPORT.md.

## Not produced yet
UI_ALIGNMENT.md, TEST_REPORT.md, FINAL_PARITY_REPORT.md: they must describe results, and nothing has been built or run.

## Wave A2 (done in code, UNVER)
- Sheet link card in panel Create Task.
- Overview screen from `timer` + `timer/sessions`.
- `UI_ALIGNMENT.md` written (partial inspection, see file).

## Wave A3 (done in code, UNVER)
Work History, Time Spreadsheet, Insights from the website's own `lib/waktu` via new routes in `website-patch/`. Next: deploy patch, typecheck both repos, add `workspaces` routes if missing, Preferences/Break Reminder (needs a preference store: web has `notif-prefs` only).
