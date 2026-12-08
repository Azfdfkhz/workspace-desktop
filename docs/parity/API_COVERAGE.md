# API Coverage

Source: CONTRACT.md plus calls found in `src/` (`ipc.api`, `timeapi.ts`, `ipc.ts`). Endpoints are as documented, not tested.

## Documented and used
auth/*, me, meta, tasks (list/detail/create), tasks/:id/status|checklist|comments|review|revise, PATCH/DELETE tasks/:id, PUT tasks/:id/assignees, POST tasks/:id/archive, POST|PUT|DELETE checklist,
notifications (+read, read-all), uploads(+complete), drive-upload(+complete), submissions, activities, sheets, sheets/preview,
timer, timer/start|break|pause|stop|heartbeat|sessions.

## Used in code but NOT in CONTRACT.md (document before relying on them)
- `GET /api/desktop/workspaces`
- `POST /api/desktop/workspaces/select`
Verified against `team-workspace-main_6`: **neither route exists in the website source.** RPCs `my_workspaces()` and `set_active_workspace(uuid)` exist (0012).

## Needed by the PRD with no documented endpoint (do not invent; ask the web owner / read the web routes)
| PRD area | Missing capability |
|---|---|
| Projects | list with details, create, edit, project-filtered task query |
| Calendar | none strictly required if built from `GET tasks` due dates; confirm the web calendar rules |
| Documents | list, folders, folder navigation, Docs/Sheets viewer, spreadsheet table view, Input & Output, permissions, Drive connection status, registration |
| Team | members, roles, custom roles, permissions, invitations, suspend, ownership transfer |
| Work History | PATCH READY: `timer/history`, `DELETE timer/sessions/:id` in `website-patch/` (not yet in the website) |
| Time Spreadsheet | PATCH READY: rows from `timer/history`; CSV via `format=csv` |
| Insights | PATCH READY: aggregates from `timer/history` (web's `lib/waktu`); export = web `/insights/export` |
| Settings | web-synced preferences (workspace, account, notifications, Drive status) |
| Dashboard | server-side "completed this week" counter |
| Tasks | filters by priority/project/assignee/overdue (check whether `GET tasks` accepts them), submission and review history |

`timer/sessions` is documented as today's sessions plus `reference`; confirm whether it accepts a date range before building history on it.

## Wave A note
`GET tasks` is now also called with the documented `offset` parameter (Calendar paging). Activity, task edit/assignees/archive/delete/checklist from the panel reuse endpoints already used by the island. No new endpoints. Detailed blocked operations: `BLOCKED_API_REQUIREMENTS.md`.

## Wave A3 note
New desktop calls: `GET timer/history`, `DELETE timer/sessions/:id` (both require the new web routes in `website-patch/`). `timer/sessions` in the website already returns today only, as documented.
