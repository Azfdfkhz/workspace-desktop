# UI Alignment (Calm Productivity design archive)

Archive: `Workspace — Calm Productivity UI_UX (Desktop + Website)`, 18 PNG. Earlier website-token alignment is in `docs/ui-alignment/`.

## Inspected so far
Viewed in full: Overview, Work History, Break Reminder, Time Spreadsheet, Insights, Preferences (all "— Desktop" sheets).
Listed but NOT yet viewed: Focus Workspace (both), Istirahat berjalan, Focus Workspace — Istirahat, Island & Bubble, Dynamic Island & Floating Bubble, and the website variants of Overview, Work History, Time Spreadsheet, Insights, Preferences, Break Reminder.

## Screen mapping
| Design sheet | Desktop screen | Status | Dependency |
|---|---|---|---|
| Overview — Desktop | `screens/overview.tsx` | PART, UNVER. Hero timer, Jeda, today's totals/session count, last finished sessions, work reference. | "Aktivitas terakhir" limited to today (no documented history range) |
| Focus Workspace | `screens/focus.tsx` | existing | not re-compared in this pass |
| Break Reminder (modal "A little break?", Nanti saja / Istirahat) | none | NOT started | milestone (30/45/60/90) and suggested break length are preferences; no documented storage (BLOCKED_API_REQUIREMENTS §7, §9) |
| Work History | `screens/history.tsx` | IMPL, UNVER, needs web patch | grouping by Proyek/Aset/Tahap and session notes not built (no data in web model) |
| Time Spreadsheet | `screens/spreadsheet.tsx` | IMPL, UNVER, needs web patch | no Kolom picker, no Filter popover, export = copy CSV |
| Insights | `screens/insights.tsx` | IMPL, UNVER, needs web patch | "Progress Overview" not built (web Insights has none) |
| Preferences (break reminder, timer display, time format, storage Perangkat/Workspace, export format) | none | BLOCKED | web-synced preferences schema |

## Conflict to decide
The Calm sheets use a sage/cream palette with a "W" mark and Inter-style type. The repo was already re-skinned to the website's Teamspace tokens (mint/forest, Poppins, "T" mark; `docs/ui-alignment/`). New Calm screens (Overview) were built with the current website tokens and the sheets' layout, not their colours. PRD §7.3 asks for colour relationships from the sheets; §1 and the earlier alignment ask for website parity. Decision needed: keep website tokens (recommended: one token source, parity script) or add a Calm theme.

## Not verified
No screenshot of the new Overview was taken and nothing ran in Tauri. Syntax check only.
