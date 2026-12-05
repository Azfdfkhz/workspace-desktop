# 3. Component mapping

| Website | Desktop | How |
|---|---|---|
| `globals.css` `.card .btn .btn-primary .btn-danger .btn-sm .btn-icon .input .label .badge .divider` | same class names in `src/styles.css` | copied recipe-for-recipe (same utilities) |
| `Icon.tsx` | `components/Icon.tsx` | copied; +`minus`, `lock`, `check` (same stroke style) |
| `Avatar.tsx` | `components/Avatar.tsx` | copied |
| `HeroArt.tsx` | `components/HeroArt.tsx` | copied verbatim; also on the auth brand panel |
| `task/TaskStepper.tsx` | `components/TaskStepper.tsx` | copied; shown on task detail |
| `ui.tsx` `STATUS` / `StatusBadge` / priority colours | `ui.tsx` `STATUS`, `StatusBadge`, `PRIORITY_CLS`, `RING` | same labels + classes |
| `PageHeader` | `ui.tsx` `Header` | 26px title, muted sub, right actions; still a window drag region |
| `Empty`, `ErrorBanner` | `ui.tsx` `Empty`, `ErrorBox`, `Info` | dashed empty card, `bad-soft` / `primary-soft` banners |
| `TugasRow` | `tasks.tsx` `TaskRow` | ring · title · project dot · due · badge · action; title and action are two real buttons, as on the website |
| Dashboard (hero, Up next, stat tiles, task list, side card) | `tasks.tsx` `Home` | same structure, fed by existing `me.stats`, tasks and notifications endpoints |
| `Nav` (floating sidebar, sections, active state, profile) | `App.tsx` + `.app-sidebar`, `.nav-link` | icon rail below 820px (Desktop windows resize to 480) |
| `TopBar` | `App.tsx` + `.topbar*` | bar = page name + connection state (drag region), `+ Buat tugas` (leader/mgmt), bell with count, avatar → settings, window controls |
| Settings tabs (underline) | `misc.tsx` `SettingsScreen` | same |
| `NotifToggles` switch rows | `misc.tsx` `Row` + `.switch` | real checkbox with `role=switch` |
| `ThemeToggle` (3 preview cards) | `misc.tsx` `General` | replaces `<select>`; same `save_settings {theme}` call |
| `UploadBox` dashed drop area | `tasks.tsx` `SubmitWork` | same `pick_file` flow |
| `lib/datetime` `greeting`, `dueLabel`; `lib/activity` `colorFor`, `initials`; `task-detail` `STEPS`/`stepIndex` | `lib/format.ts` (+ `format.test.ts`) | pure ports; WIB |

Desktop-native pieces kept: frameless window + drag regions, window controls, PIN boxes, auth card in a transparent window, Smart Snap hints, drop banner from the island, Dynamic Island and Floating Bubble as **separate** components.
