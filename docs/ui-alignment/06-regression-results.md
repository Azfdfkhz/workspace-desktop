# 8. Functional regression results

## Method
The same scripted user flows (role/text locators that work on both UIs) were run against **the original build and the new build** in headless Chromium with a mocked Tauri bridge (`tools/ui-verify/mock-tauri.js`). Every `invoke()` (command + arguments) is recorded; the trace of each flow must be **byte-identical** before vs after. Because the mock only returns fixtures, this proves *the UI sends the same requests in the same order* — it does not prove the real backend.

Controls: a deliberately broken copy of the new build (approve → request-revision) was caught by `compare.mjs`; the harness fails if any flow fails or any trace differs.

## Result: **32 / 32 flows pass on both builds; 32 / 32 IPC traces identical; 0 JavaScript errors**
| # | Flow | Before | After | IPC calls | Trace |
|---|---|---|---|---|---|
| 1 | auth: wrong PIN then correct PIN then password login | pass | pass | 6 | identical |
| 2 | auth: OTP login | pass | pass | 5 | identical |
| 3 | auth: workspace picker → continue | pass | pass | 5 | identical |
| 4 | auth: first-run setup wizard (server → PIN → recovery → shortcut) | pass | pass | 2 | identical |
| 5 | nav: every top-level screen reachable | pass | pass | 4 | identical |
| 6 | task: change status + cancel confirm | pass | pass | 8 | identical |
| 7 | task: toggle checklist + post comment | pass | pass | 8 | identical |
| 8 | task: reviewer approves | pass | pass | 6 | identical |
| 9 | task: reviewer requests revision | pass | pass | 6 | identical |
| 10 | task: submit work (pick file → upload → submission) | pass | pass | 8 | identical |
| 11 | task: list search + status filter + scope tab | pass | pass | 6 | identical |
| 12 | task: create new task | pass | pass | 5 | identical |
| 13 | notifications: open item + mark all read | pass | pass | 8 | identical |
| 14 | settings: theme → dark | pass | pass | 3 | identical |
| 15 | settings: general toggles | pass | pass | 5 | identical |
| 16 | settings: island prefs (toggles + sliders + selects) | pass | pass | 7 | identical |
| 17 | settings: shortcuts save + test | pass | pass | 4 | identical |
| 18 | settings: security (lock confirm, change PIN) | pass | pass | 3 | identical |
| 19 | settings: change PIN form | pass | pass | 3 | identical |
| 20 | settings: troubleshooting (diagnostics, reconnect, cache confirm) | pass | pass | 6 | identical |
| 21 | chrome: open web, window minimize/close, Escape | pass | pass | 6 | identical |
| 22 | task: Open in Workspace deep link | pass | pass | 5 | identical |
| 23 | dashboard: row action + Lihat semua + stat card navigation | pass | pass | 6 | identical |
| 24 | island: hover peek → task tab → open row | pass | pass | 5 | identical |
| 25 | island: peek → notifications tab → open | pass | pass | 4 | identical |
| 26 | island: peek → open app button | pass | pass | 3 | identical |
| 27 | island: overdue pill action | pass | pass | 5 | identical |
| 28 | island center: open, create task, view detail, toggle checklist, comment | pass | pass | 8 | identical |
| 29 | island center: new-task form submit | pass | pass | 7 | identical |
| 30 | island center: activity tab loads | pass | pass | 4 | identical |
| 31 | bubble: orb → menu → tasks / notifications / settings | pass | pass | 5 | identical |
| 32 | bubble: more → notes persists text, tools → new task / lock / hide | pass | pass | 3 | identical |

## Not covered by these flows
Real backend responses and error paths; real window operations (resize/snap/drag in an actual window); OS notifications and global shortcuts (Rust side, untouched); the pending-drop banner with real dropped files; keyboard-only navigation. `src-tauri/`, `src/lib/ipc.ts`, `src/lib/types.ts`, `src/island/center.ts` and `src/island/model.ts` have **no diff** against the original.

## Unit tests
| | Before | After |
|---|---|---|
| Passing | 10 | 18 (`pills` incl. new status-badge assertions, `tugas`, `format` ×6, 2 `bubble` tests unblocked) |
| Failing | 5 (`bubble.test.ts`) | 3 (`bubble.test.ts`) |

The 5 baseline failures came from a hand-written DOM mock missing `document.documentElement`. Adding it (and `body`) fixed two. The remaining three assert internals of an older island (`bubble.ts` has only 3 cosmetic lines changed — avatar palette ×2, quick-menu colour vars) and were failing before this work; they need a rewrite against the current island, which is outside a visual task.
