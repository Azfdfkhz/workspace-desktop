# 2. Design token mapping

`src/design/tokens.css` blocks 1–2 are **generated verbatim** from the website's `src/app/globals.css`; `tools/ui-verify/token-parity.mjs` re-checks all of them (90/90 identical, and it fails when a value is tampered with).

## Website tokens (light / dark) — now used by the Desktop
| Token | Light | Dark |
|---|---|---|
| `--canvas` | #F1F3F0 | #0F211D |
| `--surface` | #FFFFFF | #16302B |
| `--sunken` | #F5F6F4 | #1B3C34 |
| `--line` | #E6E9E5 | #1D4B40 |
| `--ink` | #16302B | #F1F3F0 |
| `--muted` | #6B7B75 | #A0B8AF |
| `--primary` | #1F8A70 | #1F8A70 |
| `--primary-dark` | #14594A | #BFEBDD |
| `--primary-soft` | #DDF3EA | #14594A |
| `--forest` | #1D4B40 | #1D4B40 |
| `--hero-a` | #BFEBDD | #1D4B40 |
| `--hero-b` | #E8F8F0 | #14594A |
| `--on-primary` | #FFFFFF | #FFFFFF |
| `--ok` | #2E8B57 | #50BA7E |
| `--ok-soft` | #E1F3E8 | #184232 |
| `--warn` | #B9740F | #E0A446 |
| `--warn-soft` | #FBEFD6 | #423418 |
| `--bad` | #C8483E | #E87C70 |
| `--bad-soft` | #FBE6E3 | #462422 |
| `--info` | #4C6FE0 | #8AA0F0 |
| `--info-soft` | #E4EAFC | #202E5C |
| `--primary-deep` | #1D735A | #1F8A70 |
| `--faint` | #94A3B8 | #80A096 |
| `--peach` | #FED7AA | #FED7AA |
| `--peach-ink` | #9A3412 | #9A3412 |
| `--primary-hover` | #14594A | #1D4B40 |
| `--primary-press` | #1D4B40 | #1D4B40 |
| `--primary-light` | #DDF3EA | #14594A |
| `--line-strong` | #D0D6D1 | #286455 |
| `--bad-line` | #F4C8C3 | #6E3430 |
| `--neutral-soft` | #F5F6F4 | #1B3C34 |
| `--skeleton` | #E0E5E1 | #21463D |
| `--art-1` | #C5EBDD | #1D4B40 |
| `--art-2` | #A3DEC7 | #14594A |
| `--art-3` | #70C4A3 | #1F6E5A |
| `--art-4` | #3FA17E | #1F8A70 |
| `--art-5` | #1B4C3E | #0F211D |
| `--art-6` | #2B7D65 | #186450 |
| `--art-sun` | #E8F7F0 | #BFEBDD |
| `--blue` | #3B6CDC | #7DA0F0 |
| `--blue-soft` | #E6EEFE | #1F273D |
| `--purple` | #8B4FD8 | #B08CE8 |
| `--purple-soft` | #F1E6FD | #2B213A |
| `--indigo` | #4F46E5 | #9696F0 |
| `--indigo-soft` | #E9E9FC | #24243E |

Tailwind names are identical to the website (`bg-canvas`, `bg-surface`, `bg-sunken`, `text-ink`, `text-muted`, `border-line`, `bg-primary-deep`, `bg-primary-soft`, `text-primary-dark`, `bg-bad-soft`, …; see `tailwind.config.ts`).

## Old Desktop token → website token
| Old (Desktop) | Replaced by |
|---|---|
| `--c-canvas` `#EAE7DC`, `--sidebar` | `--canvas` |
| `--c-surface` `#EBE8DE`, `--au-bg`, island `--surface` | `--surface` |
| `--c-ink`, `--au-ink`, island `--ink` | `--ink` |
| `--c-muted`, `--au-ink2`, island `--ink-2` | `--muted` |
| `--c-line`, `--au-line`, island `--line` | `--line` (`--line-strong` for control borders) |
| `--c-primary` `#B6CEA6` (buttons) | `--primary-deep` (CTA) / `--primary` (accent) |
| `--c-primary-light`, `--au-brand-bg`, island `--brand-100`/`--accent-bg` | `--primary-soft` (active/selected) / `--primary-light` (badge) |
| `--au-cta` `#0F9B6A`, `--au-brand` `#2F8F5B`, island `--brand-600` | `--primary-deep` |
| `--c-bad` / `--au-danger` / island `--danger` | `--bad`, `--bad-soft`, `--bad-line` |
| `--c-warn` / `--au-warn` / island `--warn` | `--warn`, `--warn-soft` |
| `--c-ok` | `--ok`, `--ok-soft` |
| `--au-info`, island `--info` (blue) | `--info`, `--info-soft` |
| island `--chip`, `--track` | `--sunken`, `--skeleton` |
| `--shadow-soft`, island `--shadow*` | `--shadow-card` (= website `boxShadow.card`), `--shadow-float` (floating windows) |
| Inter | Poppins 400/500/600/700 |

## Desktop-only additions (do not redefine any website token)
* `--font-sans`, `--shadow-card`, `--shadow-float`.
* **Capsule palette** for the always-dark idle island / tooltips, assembled from the website's *dark-theme* values: `--capsule` (= dark surface `#16302B`), `--capsule-line`, `--capsule-ink`, `--capsule-muted`, `--capsule-bad`, `--capsule-ok`.
* `--i-*` aliases in `src/island/tokens.css` (e.g. `--i-accent: rgb(var(--primary-dark))`) so the island's vanilla CSS stays readable. They add no colours.

## Spacing / radius / type (from website Tailwind usage)
Page title 26px/semibold/tight · body 14px · small 12px · section label 11px uppercase tracking .08em · controls `rounded-xl` (12px) · small controls `rounded-lg` · cards `rounded-3xl` (24px) · sections `rounded-[28px]` · hero `rounded-[32px]` · sidebar inset 20px, width 264px · TopBar height 44px / radius 14px.
