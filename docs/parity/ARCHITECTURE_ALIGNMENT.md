# Architecture Alignment

Pattern in place: React UI -> Tauri IPC (`api_request`) -> Rust (Bearer, refresh, keyring) -> `/api/desktop/*` -> Supabase RLS. It matches the PRD and should not change.

Compliant: no service-role key; token only in Rust (`api.rs`, `vault.rs`); `api_request` restricts paths to `/api/desktop/` and refuses `auth/`; timer rules read from the server; Drive upload is the primary path.

Deviations to review:
1. `island/tugas.ts` copies web task-tab rules (WIB date buckets) into the client. Acceptable only while tested against the web rules; prefer a server filter if one exists.
2. Dashboard "completed this week" is client-computed from 50 items.
3. Task-state logic lives twice (panel React and island vanilla TS). A shared API module (like `timeapi.ts`) for tasks would remove the duplication.
4. `workspaces` endpoints undocumented (see API_COVERAGE).
5. Design tokens: `calm.css` overrides web-generated tokens (see STATUS, token-parity tool).
