-- PRD v2.0 backend additions for the Team Workspace (Supabase / Postgres). Review against your real schema before applying.
-- The desktop client never talks to these tables directly; it uses /api/desktop/* (see CONTRACT.md).

-- 1. New task status ------------------------------------------------------------------
-- If tasks.status is a Postgres enum:
--   ALTER TYPE task_status ADD VALUE IF NOT EXISTS 'pending_approval';
-- If it is text + CHECK constraint, drop and recreate the check with the extra value.

alter table tasks add column if not exists drive_folder_id text;
alter table tasks add column if not exists started_at   timestamptz;
alter table tasks add column if not exists submitted_at timestamptz;
alter table tasks add column if not exists completed_at timestamptz;

-- 2. Activity feed (PRD §9 task_activities) ---------------------------------------------
create table if not exists task_activities (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  task_id      uuid references tasks(id) on delete set null,
  actor_id     uuid references auth.users(id) on delete set null,
  activity_type text not null,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists task_activities_ws_time on task_activities (workspace_id, created_at desc, id desc);
create index if not exists task_activities_ws_type on task_activities (workspace_id, activity_type, created_at desc);
alter table task_activities enable row level security;
-- Members of the workspace can read; writes only through the API (service role).
create policy task_activities_read on task_activities for select
  using (exists (select 1 from workspace_members m where m.workspace_id = task_activities.workspace_id and m.user_id = auth.uid()));

-- 3. Approval of member proposals ------------------------------------------------------
-- Reuse task_reviews (PRD §9) with review_status in ('approved','rejected','revision_requested').
create table if not exists task_reviews (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references tasks(id) on delete cascade,
  reviewer_id uuid references auth.users(id) on delete set null,
  review_status text not null check (review_status in ('approved','rejected','revision_requested')),
  review_note text,
  created_at  timestamptz not null default now()
);

-- 4. Attachment ↔ Drive metadata (PRD §9 task_attachments) -----------------------------
alter table task_attachments add column if not exists drive_file_id text;
alter table task_attachments add column if not exists external_url  text;

-- 5. desktop_preferences (PRD §9) is intentionally NOT created: preferences live in the desktop app's local
-- settings.json (PRD §8 "penyimpanan konfigurasi lokal"; FR-037 persists across restarts).
