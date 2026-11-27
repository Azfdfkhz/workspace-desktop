# Workspace Desktop — Full UI Design System

## Design direction
Hybrid Minimalist + Dynamic Island. The desktop app uses a calm workspace palette, a persistent left navigation rail, a native frameless title bar, and content-first screens. The Dynamic Island remains a separate always-on-top Tauri WebviewWindow.

## Layout
- Main Workspace target size: 1040 × 720 logical pixels.
- Minimum panel size: 480 × 560 logical pixels.
- Sidebar: 226 px; collapses to an icon rail below 820 px.
- Native title bar: 43 px.
- Main content scrolls independently from the app shell.
- Authentication/setup uses a centered panel to keep forms focused.

## Visual tokens
- Primary: Workspace green (`--c-primary`).
- Canvas: soft neutral green-gray (`--c-canvas`).
- Surface: white / deep green-gray in dark mode (`--c-surface`).
- Ink: high-contrast dark green-gray (`--c-ink`).
- Muted: secondary text (`--c-muted`).
- Line: subtle separators (`--c-line`).
- Success, warning, and danger use distinct semantic colors.

## Components
- Brand lockup and workspace switcher.
- Sidebar navigation with unread count.
- User profile and help panel.
- Native title bar with connection state, minimize, and close.
- Dashboard greeting, task metrics, task rows, upcoming deadline, and latest notifications.
- Task search, scope tabs, status filters, detail and submission surfaces.
- Notification list with unread treatment.
- Settings tabs, form controls, security actions, and diagnostics.
- Authentication panel for setup, lock, recovery, and Workspace login.
- Dynamic Island compact and activity states in the independent bubble window.

## Interaction principles
- Hover feedback is subtle and does not move layout.
- Primary actions use the Workspace green.
- Destructive actions use semantic danger styling.
- Focus rings remain visible for keyboard use.
- Reduced-motion preference disables nonessential transitions.
- Main content and navigation remain usable at smaller window sizes.

## Scope note
This design pass updates the full frontend visual shell and screen styling. It does not claim Smart Snap, persistent panel geometry, or user-facing Dynamic Island preferences are implemented. Those remain separate functional work items.
