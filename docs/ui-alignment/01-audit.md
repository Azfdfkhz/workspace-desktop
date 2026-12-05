# 1. Website vs Desktop UI audit

Method: read both repos, then measured the *built* Desktop (`dist/`) in Chromium with mocked IPC (82 baseline screenshots, kept in `screens/` as the "BEFORE" halves).

## Headline finding
The Desktop contained **three mutually inconsistent visual systems, none of them the website's**:

| Surface | Palette / type | Identity |
|---|---|---|
| Main panel (`styles.css`) | "Sage Organic": warm cream canvas `#EAE7DC`, primary `#B6CEA6`, ink `#2C3528`; `--c-*` tokens; Inter | "W" tile + "workspace DESKTOP" |
| Auth / lock / setup (`au-*`) | Cool white, CTA `#0F9B6A`, brand `#2F8F5B`, ink `#1B2420`; `--au-*` tokens; Inter | green/brown "K" logo |
| Dynamic Island + Bubble (`island/tokens.css`) | Black capsule `#121815`, blue `#3B82F6` / amber `#F59E0B` / red `#E5484D`; `--brand-*`/`--ink`… tokens; Inter | "K" logo, saturated avatar colours |
| **Website (source of truth)** | Teamspace mint/forest: canvas `#F1F3F0`, primary `#1F8A70`, primary-deep `#1D735A`, ink `#16302B`; one token set with light + dark; **Poppins** | rounded-square "T" + "Teamspace" |

## Measured differences (before → after)
| Metric | Before | After |
|---|---|---|
| Token systems | 3 (`--c-*`, `--au-*`, island `--brand-*`/…) | 1 (`design/tokens.css`) + a thin `--i-*` alias layer in the island |
| Distinct hex literals in `src` | 63 | 9 (6 = website avatar palette, 2 = fixed theme-preview swatches, 1 = white switch knob) |
| Typeface | Inter | Poppins (same as website), bundled locally (CSP is `default-src 'self'`) |
| Legacy-palette markers in built JS/CSS | 12 of 16 scanned present | 0 of 17 |
| Brand mark | "W" tile / "K" logo | "T" tile (website) |

## Pattern-level gaps (all addressed)
* **Shell:** website = floating rounded-[28px] sidebar on a canvas + TopBar (search, create, bell, avatar). Desktop = flat tinted sidebar + hairline title bar.
* **Cards:** website = soft white surfaces, `rounded-3xl`/`[28px]`/`[32px]`, no hairlines. Desktop = bordered cream cards.
* **Type scale:** website 26px page titles, 14px body. Desktop leaned on small type: 50 of its 147 `font-size` declarations were ≤ 11px.
* **Status vocabulary/colours:** website "Dikerjakan" green, "Direview" amber, "Revisi" red, "To do" neutral. Desktop mixed "Sedang Dikerjakan"/"Menunggu Review"/"Ditugaskan"; island showed in-progress as *blue* and to-do as *green*.
* **Notifications:** website = bell in TopBar with red badge. Desktop = sidebar item.
* **Settings:** website = underline tabs, switch rows, 3 theme preview cards. Desktop = pill tabs, checkboxes, `<select>`.
* **Counts:** website uses red (`bad`) for "needs attention" counts; island used blue.

## Out of scope / intentionally not copied
Global search, Calendar, Documents, Team, Activity pages, workspace dropdown and sign-out menu exist on the website but have no Desktop feature or data source; adding them would be new functionality, not alignment.
