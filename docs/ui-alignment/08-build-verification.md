# 10. Build verification report

Environment: Node 22, Vite/TypeScript/Vitest from `package-lock.json`. **No Rust toolchain in the build sandbox.**

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit` | ✅ 0 errors (before: 0) |
| Production web build | `npx vite build` | ✅ built in ~2.9 s (before: ✅) |
| Unit tests | `npx vitest run` | 18 pass / 3 fail — the 3 are pre-existing (before: 10 / 5), see [06](06-regression-results.md) |
| Token parity | `token-parity.mjs` | ✅ 90 / 90 identical (negative control: tampering one value → exit 1) |
| Regression | `flows.mjs` + `compare.mjs` | ✅ 32 / 32 identical IPC traces |
| Visual consistency | `consistency.mjs` | ✅ 37 / 37 |
| Bundle hygiene | grep `dist/` | ✅ no mock/fixture strings shipped; `tools/` not referenced by the build |
| Rust / Tauri | `src-tauri/` | **not built** — directory has no changes vs the original |

Bundle size: JS 221 kB + 82 kB (before 205 + 82), CSS 43 + 49 kB (before 40 + 38), fonts 4 × Poppins woff2 ≈ 31 kB replace 4 × Inter woff; `dist/` 460 K vs 496 K.

## Required smoke test on real hardware (not done here)
1. `npm run tauri dev` — confirm Poppins renders in the main window, auth card and island (fonts load from `/fonts/*.woff2`, same mechanism Inter used; CSP is `default-src 'self'`).
2. Auth window: transparent window background and the card's drop shadow are not clipped; `.au-card:has(.au-split)` (workspace picker) needs `:has()` support — fine on current WebView2/WKWebView, check the WebKitGTK version on Linux.
3. Frameless drag: drag from the TopBar and page headers; minimize/close; resize down to 480×560 (icon rail).
4. Island: the window auto-sizes from DOM measurements — confirm the idle pill, peek (hover) and Control Center are not clipped with Poppins on a real display; confirm Floating Bubble mode, drag, snap and quick menu.
5. Light / dark / system theme switch while the island is open.
6. Windows high-DPI scaling (125 / 150 %).

## Files
Changed: `App.tsx`, `ui.tsx`, `styles.css`, `tailwind.config.ts`, `screens/{tasks,misc,auth}.tsx`, `bubble.ts` (3 lines), `island/{capsule.css,center.css,tokens.css,dom.ts,icons.ts,pills.ts}`, tests (`bubble.test.ts`, `pills.test.ts`). Added: `src/design/tokens.css`, `src/lib/format.ts(+test)`, `src/components/{Icon,Avatar,HeroArt,TaskStepper}.tsx`, `public/fonts/poppins-*.woff2` (+OFL licence), `tools/ui-verify/`, `docs/ui-alignment/`. Removed: Inter fonts.
