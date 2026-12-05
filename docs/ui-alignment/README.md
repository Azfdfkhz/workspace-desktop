# Team Workspace Desktop — UI alignment (deliverables)

The Desktop app now uses the Team Workspace website's design language: **one token source** (generated from the website's `globals.css`), Poppins, the website's component recipes, the floating-sidebar + TopBar shell, and website-style Dynamic Island / Floating Bubble. Behaviour, IPC and the Rust side are unchanged.

| # | Deliverable | Where |
|---|---|---|
| 1 | Website vs Desktop UI audit | [01-audit.md](01-audit.md) |
| 2 | Design token mapping | [02-token-mapping.md](02-token-mapping.md) |
| 3 | Component mapping | [03-component-mapping.md](03-component-mapping.md) |
| 4 | Updated Desktop design system | [`../../DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md), `src/design/tokens.css`, `tailwind.config.ts`, `src/styles.css` |
| 5–7 | Redesigned screens, Dynamic Island, Floating Bubble | [05-redesign-notes.md](05-redesign-notes.md) + before/after images in [`screens/`](screens/) |
| 8 | Functional regression results | [06-regression-results.md](06-regression-results.md) |
| 9 | Visual consistency report | [07-visual-consistency.md](07-visual-consistency.md) |
| 10 | Build verification report | [08-build-verification.md](08-build-verification.md) |

## Re-running the checks

```bash
npm ci && npx tsc --noEmit && npx vitest run && npx vite build
cd tools/ui-verify && npm ci
node token-parity.mjs <path>/team-workspace/src/app/globals.css          # 90/90 website tokens identical
node shots.mjs ../../dist ./out                                           # every screen + island/bubble state, light+dark
node flows.mjs <old-dist> before.json && node flows.mjs ../../dist after.json && node compare.mjs before.json after.json
node consistency.mjs ../../dist <path>/team-workspace/src/app/globals.css # computed styles vs website tokens
```
`tools/ui-verify` is dev-only (headless Chromium + a mocked Tauri bridge); it is not part of the app bundle.

## Read this first: what was and was not verified
* **Verified (measured):** typecheck, build, unit tests, 90/90 token parity, 37 computed-style checks in light+dark, 32 user flows with identical IPC traces before vs after, 82 screenshots.
* **Not verified:** the app was **not run inside a real Tauri shell** (no Rust toolchain or GUI in the build sandbox). Visual checks used headless Chromium with a mocked bridge. Please smoke-test on Windows/Linux/macOS — see the checklist in [08-build-verification.md](08-build-verification.md).
* 3 unit tests in `src/bubble.test.ts` were already failing before this work (stale mocks of an older island) and still fail; see [08](08-build-verification.md).
