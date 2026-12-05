# Workspace Desktop — Design System

> Replaces the earlier "Sage Organic" document. The Desktop now follows **Team Workspace (website)**; the website is the source of truth.

## Rules
1. **One token source:** `src/design/tokens.css` (blocks 1–2 are generated from the website's `globals.css`; verify with `tools/ui-verify/token-parity.mjs`). Never hard-code colours — use Tailwind names (`bg-surface`, `text-muted`, `border-line`, `bg-primary-deep`, `bg-primary-soft`, `text-primary-dark`, `bg-bad-soft` …) or `rgb(var(--token) / alpha)`.
2. **Typeface:** Poppins 400/500/600/700, bundled in `public/fonts` (CSP allows `'self'` only).
3. **Light/dark:** `<html data-theme>` is set by the app; every colour comes from tokens, so both themes work without per-component code. The always-dark island capsule uses `--capsule-*`.
4. **Shape:** controls `rounded-xl` · cards `rounded-3xl` · sections `rounded-[28px]` · hero `rounded-[32px]` · TopBar `14px`. Surfaces are soft white cards on the canvas (shadow `shadow-card`), not hairline boxes.
5. **Type scale:** page title 26px semibold · section title 18–24px bold · body 14px · small 12px · section label 11px uppercase.
6. **One primary action per view:** `.btn-primary` (`primary-deep`). Selected/active = `primary-soft` + `primary-dark`. "Needs attention" counts = `bad`.
7. **Status:** always `StatusBadge` / `STATUS` from `src/ui.tsx` (same labels and colours as the website). Task rows use `TaskRow`.
8. **Don't** add a new colour, font or radius; if the website lacks it, the Desktop doesn't invent it. Change the website tokens first, then regenerate `tokens.css`.

## Building blocks
`src/styles.css` (`.card .btn .btn-primary .btn-danger .btn-sm .btn-icon .input .label .badge .pill .switch`, window shell, auth card, PIN boxes) · `src/ui.tsx` (`STATUS`, `StatusBadge`, `PriorityBadge`, `Header`, `Empty`, `ErrorBox`, `Info`, `Confirm`, `Field`, `PinInput`) · `src/components/` (`Icon`, `Avatar`, `HeroArt`, `TaskStepper`) · `src/lib/format.ts` (`greeting`, `dueLabel`, `colorFor`, `stepIndex`). Island/Bubble: `src/island/tokens.css` (`--i-*` aliases only).

Details: `docs/ui-alignment/`.
