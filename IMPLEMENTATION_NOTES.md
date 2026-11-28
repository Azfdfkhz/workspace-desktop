# Workspace Desktop — Full UI Design Pass

## Design decisions
- Dynamic Island: Auto (existing bubble implementation retained as the starting point).
- Workspace: Free Window + Smart Snap selected as the product direction; Smart Snap is not implemented in this pass.
- Animation: Smooth.
- Visual: Hybrid Minimalist + Dynamic Island.

## Full design changes in this archive
1. Rebuilt the authenticated app shell with a persistent left sidebar, workspace switcher, profile area, help area, and native title bar.
2. Replaced the bottom tab navigation with a desktop navigation rail.
3. Expanded the default Workspace panel from 380 × 580 to 1040 × 720 logical pixels.
4. Added a minimum panel size of 480 × 560 logical pixels to retain responsive behavior when resized.
5. Redesigned the dashboard hierarchy with greeting, workspace context, metric cards, task sections, deadline, and notifications.
6. Added a unified design system for surfaces, typography, spacing, controls, badges, cards, forms, and semantic states.
7. Redesigned setup, lock, recovery, and login presentation as a centered authentication panel.
8. Refined task list, task detail, notifications, settings, and troubleshooting surfaces through shared layout styling.
9. Added compact sidebar behavior for narrower windows and reduced-motion support.
10. Kept existing API calls, IPC contracts, authentication, task actions, notification actions, and security flows intact.

## Existing Dynamic Island foundation
The project already contains a separate bubble WebviewWindow with a capsule layout, local clock, activity indicators, and smooth width transitions. This design pass retains that implementation. Its task preview remains a compact count rather than a full interactive preview card.

## Functional pass (this archive)
Smart Snap, persistent panel geometry, Dynamic Island settings, and an expanded island summary (with nearest deadline) are now written. See STATUS.md for details and unverified risks.

## Not included in the original design pass (now addressed, see above)
- Smart Snap to monitor edges/corners.
- Persistent Workspace panel position and size.
- User-facing Dynamic Island behavior and position settings.
- Expanded interactive task preview inside the Dynamic Island.
- Native platform-specific window snapping.

## Verification
- `npm run build` was attempted but could not proceed because dependencies are not installed in this environment (`vite/client` type definitions unavailable).
- Rust/Cargo toolchain is unavailable in this environment, so `cargo check` and native runtime verification were not performed.
- Treat this archive as an implementation handoff requiring local dependency installation and platform testing, not as a verified release build.

## Local verification commands
```bash
npm ci
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
npm run tauri:dev
```
