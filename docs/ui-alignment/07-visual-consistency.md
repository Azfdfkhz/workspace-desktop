# 9. Visual consistency report

## Computed-style check against the website tokens (`tools/ui-verify/consistency.mjs`)
The running UI is queried with `getComputedStyle` and compared with the values parsed from the website's `globals.css`, in **light and dark**: **37 / 37 checks pass.**

Checked: canvas, sidebar surface + 28px radius, active-nav fill + text, body text colour, Poppins family and all four weights actually loaded from the bundle, primary CTA, brand mark, TopBar surface + 14px radius, five status badges (bg + text), bubble orb colour, island font. Plus a scan of the built JS/CSS for 17 legacy colour/typeface markers: **0 found** (the original build has 12 of them).

## Coverage
82 screenshots = 41 states × light/dark: 4 auth screens + lockout/wrong-PIN, dashboard (leader, member, wide 1360px, narrow 700px rail, minimum 480×560), task list, detail (revision / review), create, submit, notifications, 5 settings tabs; island idle (active / clear / locked / offline), peek ×3, pill, Task Control Center ×4; bubble orb ×2, menu, more, tools. Selected pairs: `screens/`.

## Defects found by this process and fixed
* Idle capsule clipped its caption ("1 rev…") because Poppins is wider — pill max-width raised.
* Top-bar page name truncated at the 1040px default — redundant prefix removed; `+ Buat tugas` collapses to `+` ≤640px.
* Auth window controls lost styling in the rewrite — restored with the shared `.win-btn`.
* Island tab/bell counts stayed blue (CSS specificity) — now the website's red.

## Known remaining differences / risks
1. **Contrast inherited from the website palette.** Measured WCAG ratios (4.5 : 1 = AA for small text; ⚠ = below):

| Text on background | Light | Dark |
|---|---|---|
| `ink` on `surface` | 14.08 | 12.61 |
| `ink` on `canvas` | 12.61 | 14.99 |
| `muted` on `surface` | 4.45 ⚠ | 6.68 |
| `muted` on `sunken` | 4.11 ⚠ | 5.72 |
| `on-primary` on `primary-deep` | 5.75 | 4.26 ⚠ |
| `primary-dark` on `primary-soft` | 7.07 | 6.31 |
| `primary` on `primary-light` | 3.67 ⚠ | 1.93 ⚠ |
| `warn` on `warn-soft` | 3.31 ⚠ | 5.51 |
| `bad` on `bad-soft` | 3.94 ⚠ | 4.91 |
| `ok` on `ok-soft` | 3.68 ⚠ | 4.65 |
| `muted` on `neutral-soft` | 4.11 ⚠ | 5.72 |
| `primary-deep` on `surface` | 5.75 | 3.30 ⚠ |

   The Desktop mirrors the website exactly, so these are the website's own values. The worst case is the **"Dikerjakan" badge in dark mode (1.93 : 1)**; `muted` text in light mode is 4.45 : 1. Recommendation: fix them **in the website tokens** (then re-run `token-parity.mjs` / regenerate `tokens.css`) so both apps change together, rather than letting the Desktop diverge. I did not change them unilaterally.
2. **Island density.** Compact 10–12px text in the island/bubble is retained on purpose (hardware-island density); the main panel uses the website's 14px body.
3. Real-device rendering (WebView2 / WebKitGTK / WKWebView) not checked — see [08](08-build-verification.md).
4. Keyboard/screen-reader behaviour was not formally audited; native `button`/`input`/`role` semantics were kept (switches remain checkboxes, tabs keep `role=tab`).
