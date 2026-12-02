# CONTRACT — Backend API ↔ Rust core ↔ React UI

Tiga lapisan, satu arah: **React UI → (invoke) → Rust → (HTTPS Bearer) → Next.js `/api/desktop/*` → Supabase (RLS)**.
Token Supabase HANYA ada di memori Rust. WebView tidak pernah melihat token. Backend memakai anon key + token pengguna (RLS tetap berlaku), tanpa service-role key.

## 1. Backend HTTP API  (`{server_url}/api/desktop/...`, JSON)

Error (semua endpoint): HTTP status + `{ "error": { "code": string, "message": string } }`
code: `unauthorized`(401) `forbidden`(403) `not_found`(404) `validation`(422) `conflict`(409) `server`(500).

Session = `{ access_token, refresh_token, expires_at /*unix detik*/, user:{id,email} }`

| Method Path | Auth | Body / Query | Response |
|---|---|---|---|
| GET `health` | – | – | `{ok:true,time,version:"1"}` |
| POST `auth/password` | – | `{email,password}` | Session |
| POST `auth/otp` | – | `{email}` | `{ok:true}` |
| POST `auth/verify` | – | `{email,token}` | Session |
| POST `auth/refresh` | – | `{refresh_token}` | Session |
| POST `auth/logout` | Bearer | – | `{ok:true}` |
| GET `me` | Bearer | – | Me |
| GET `meta` | Bearer (leader/mgmt) | – | `{members:[{user_id,display_name,email}],projects:[{id,name}]}` |
| GET `tasks` | Bearer | `scope=mine\|all` `status=csv` `q` `limit(≤50,def 30)` `offset` | `{items:TaskSummary[],has_more}` |
| GET `tasks/:id` | Bearer | – | TaskDetail |
| POST `tasks` | Bearer (leader/mgmt → `assigned`; **member → `pending_approval`**, PRD v2) | `{title,description?,priority,due_at?,project_id?,assignee_ids[],checklist[],drive_folder_id?}` | `{id,status}` |
| PATCH `tasks/:id/status` | Bearer | `{to}` | `{ok:true,status}` |
| PATCH `tasks/:id/checklist/:itemId` | Bearer | `{done:boolean}` | `{ok:true}` |
| POST `tasks/:id/comments` | Bearer | `{body}` | `{id}` |
| POST `tasks/:id/review` | Bearer (leader/mgmt) | `{submission_id,decision:'approved'\|'revision_requested',feedback?}` | `{ok:true}` |
| GET `notifications` | Bearer | `unread=1` `limit(≤50,def 30)` | `{items:Notification[],unread_count}` |
| PATCH `notifications/:id/read` | Bearer | – | `{ok:true}` |
| POST `notifications/read-all` | Bearer | – | `{ok:true}` |
| POST `uploads` | Bearer | `{task_id,file_name,file_size}` | `{upload_url,path,mime_type,max_size}` |
| POST `uploads/complete` | Bearer | `{task_id,path,file_name,file_size}` | `{version_id,file_name}` |
| POST `submissions` | Bearer | `{task_id,message?,text?,link?,version_ids?:string[]}` | `{submission_id}` |

File upload (tidak lewat Next.js, menghindari limit body serverless): `POST uploads` → klien `PUT upload_url` (header `Content-Type: mime_type`, body = bytes, streaming + progress) langsung ke Supabase Storage → `POST uploads/complete` → kumpulkan `version_id` → `POST submissions`.

```ts
type Status = 'not_started'|'todo'|'in_progress'|'in_review'|'revision'|'completed'|'cancelled'
type Priority = 'low'|'medium'|'high'|'urgent'
type Role = 'leader'|'management'|'member'
type Me = { user:{id,email,display_name}, workspace:{id,name}, role:Role,
            stats:{ open:number, overdue:number, in_review:number /*mgr: semua; member: milik sendiri*/, revision:number, unread:number } }
type TaskSummary = { id,title,status:Status,priority:Priority,due_at:string|null,overdue:boolean,
                     project:{id,name}|null, assignees:{user_id,display_name}[] }
type Attachment = { id,source_type:'supabase'|'google_drive'|'external_link'|'text',file_name:string|null,mime_type:string|null,
                    file_size:number|null,external_url:string|null,text_preview:string|null }
type TaskDetail = TaskSummary & { description:string|null,start_at:string|null,created_at:string,
  checklist:{id,title,done}[], references:Attachment[], comments:{id,author,body,created_at}[],
  latest_submission:{id,number,message,submitted_at,submitted_by_name,attachments:Attachment[]}|null,
  latest_review:{decision:'approved'|'revision_requested',feedback:string|null,reviewed_at,reviewer_name}|null,
  allowed_status:Status[], can_submit:boolean, can_review:boolean }
type Notification = { id,event_type,title,resource_type:string|null,resource_id:string|null,read_at:string|null,created_at }
```

## 2. Rust IPC (React memanggil `invoke`)

Semua command mengembalikan error `{code:string,message:string}` (reject). Code umum: `bad_password`, `locked_out`(+`seconds`), `network`, `unauthorized`, `forbidden`, `not_found`, `validation`, `conflict`, `server`, `app_locked`, `not_ready`, `internal`.

Phase: `'setup' | 'locked' | 'login' | 'ready'`.

```ts
type Settings = { server_url:string|null, theme:'system'|'light'|'dark', bubble_pos:{x:number,y:number}|null,
  bubble_visible:boolean, start_expanded:boolean, notif_show_detail:boolean,
  shortcuts:{ toggle:{key:string,enabled:boolean}, quick_create:{key:string,enabled:boolean}, lock:{key:string,enabled:boolean} } }
// default shortcuts: toggle "Ctrl+Home", quick_create "Ctrl+Shift+N", lock "Ctrl+Shift+L"
```

| Command | Args | Returns |
|---|---|---|
| `get_phase` | – | `{phase, settings:Settings, lockout_seconds:number, me:Me\|null}` |
| `check_server` | `{url}` | `{ok:true}` (ping `/api/desktop/health`) |
| `setup_create_password` | `{server_url,password}` | `{recovery_code}` (min 8 karakter; phase→login) |
| `unlock` | `{password}` | `{phase}` |
| `recover_reset` | `{recovery_code,new_password}` | `{recovery_code}` baru (phase→ login/ready) |
| `reset_local` | – | `{}` hapus hash+settings lokal, phase→setup |
| `lock_now` | – | `{}` |
| `change_password` | `{current,new_password}` | `{}` |
| `regenerate_recovery` | `{password}` | `{recovery_code}` |
| `ws_login_password` | `{email,password}` | Me (phase→ready) |
| `ws_otp_send` | `{email}` | `{}` |
| `ws_otp_verify` | `{email,token}` | Me (phase→ready) |
| `ws_logout` | – | `{}` (phase→login) |
| `api_request` | `{method,path,body?}` path wajib diawali `/api/desktop/` tanpa `auth/` | JSON backend (auto refresh token; refuse bila locked) |
| `refresh_me` | – | Me |
| `pick_file` | – | `{path,name,size}\|null` (dialog native, filter tipe yang diizinkan, ≤10MB) |
| `upload_file` | `{task_id,path}` | `{version_id,file_name}`; emit `upload-progress` |
| `open_web` | `{path?}` | `{}` buka `server_url+path` di browser default |
| `get_settings` / `save_settings` | `{patch}` (partial, deep-merge) | Settings |
| `set_shortcuts` | `{shortcuts}` | `{results:[{action,ok,error?}]}` (simpan hanya yang ok) |
| `test_shortcut` | `{key}` | `{ok,error?}` |
| `panel_open` | `{view?:string,id?:string}` | `{}` buat window panel bila belum ada |
| `panel_close` | – | `{}` destroy window panel (bebaskan RAM) |
| `panel_mode` | `{mode:'auth'\|'dock'}` | `{}` auth = tengah layar 420×640; dock = menempel bubble 380×580 |
| `bubble_toggle` / `bubble_set_visible` | `{visible}` | `{}` |
| `bubble_start_drag` | – | `{}` (dipanggil dari window bubble) |
| `bubble_state` | – | `{locked,offline,unread,phase}` |
| `reload_interface` | – | `{}` reload webview panel |
| `restart_app` | – | tidak kembali (logout lalu restart) |
| `reconnect_backend` | – | `{ok,latency_ms}` |
| `clear_cache` | – | `{cleared_bytes}` (cache sementara saja) |
| `run_diagnostics` | – | `{items:[{name,status:'ok'\|'warn'\|'fail',detail}]}` |
| `export_logs` | – | `{path}\|null` (save dialog; log sudah diredaksi) |
| `app_version` | – | `{app,tauri}` |
| `quit_app` | – | logout + exit |

Events (Rust → JS, `listen`): `bubble-state` `{locked,offline,unread,phase}` · `phase-changed` `{phase}` · `session-expired` · `navigate` `{view:'home'|'tasks'|'create'|'notifications'|'settings'|'task', id?}` · `upload-progress` `{path,sent,total}` · `notifications-updated` `{unread}` · `settings-changed` `Settings`.
Bubble JS → Rust: click tanpa drag → `bubble_toggle`; gerak >4px saat mouse down → `bubble_start_drag`.

## 3. Aturan lintas-lapisan
- Backend tidak mempercayai klien: role/permission dari RLS + RPC yang sama dengan web.
- Rust tidak menyimpan token ke disk, log, atau webview. Pada exit normal → `auth/logout`. Setelah crash → tidak ada sesi (memori hilang).
- Notifikasi OS: default hanya "Ada N notifikasi baru" (tanpa judul task) kecuali `notif_show_detail`.
- RAM: window panel dibuat saat dibuka & di-destroy saat ditutup; polling notifikasi 60 dtk saja saat phase=ready & tidak locked, backoff saat offline.


---
## PRD v2.0 additions (Dynamic Island Task Control Center)
The island client (`src/island/*`) already calls these. Endpoints marked **NEW** do not exist on the web app yet; the island degrades gracefully (error box / "belum tersedia") until they do. SQL: `docs/backend/prd-v2.sql`.

### Status mapping (single source: `src/island/model.ts`)
| PRD v2 | Backend value | Label (UI) |
|---|---|---|
| `pending_approval` | **`pending_approval` (NEW enum value)** | Menunggu Persetujuan |
| `assigned` | `not_started` / `todo` | Ditugaskan |
| `in_progress` | `in_progress` | Sedang Dikerjakan |
| `submitted` + `in_review` | `in_review` | Menunggu Review |
| `revision_requested` | `revision` | Perlu Revisi |
| `completed` / `cancelled` | same | Selesai / Dibatalkan |

Server rules (PRD §10, must be enforced server-side, never only in the UI):
- Member `POST tasks` → forced `status='pending_approval'`, `assignee_ids` may only be the member unless policy allows otherwise.
- `pending_approval → assigned` only through `POST tasks/:id/approval` by leader/mgmt.
- Setting `in_progress` records `started_at`; a submission records `submitted_at`; `completed` only after an approving review.
- Every transition writes a `task_activities` row (audit trail).

### Additions to existing payloads (all optional, client tolerates absence)
- `TaskSummary.created_by {user_id,display_name}` ("Pemberi tugas"), `TaskSummary.progress {done,total}`.
- `TaskDetail.drive_folder {id,name,url|null}`.
- `GET tasks?status=` accepts `pending_approval`.

### NEW endpoints
| Method/path | Auth | Request | Response |
|---|---|---|---|
| POST `tasks/:id/approval` | leader/mgmt | `{decision:'approved'\|'rejected', note?}` | `{ok:true}`; approved → `assigned` + notify assignee; rejected → `cancelled` + notify proposer |
| POST `tasks/:id/references` | task participant | `{version_ids[]}` (files uploaded via `uploads/*` with `task_id`) | `{ok:true}` supporting attachments at creation |
| GET `activities` | Bearer | `type?` `cursor?` `limit(≤50,def 20)` | `{items:[{id,activity_type,actor{user_id,display_name}\|null,task{id,title}\|null,created_at,metadata?}],next_cursor\|null}`; visibility follows workspace access (FR-030) |
| GET `drive/folders` | Bearer | – | `{items:[{id,name}]}`; 404/409 when Drive is not connected |
| POST `drive/folders` | Bearer | `{name}` | `{id,name}` (created through Google Drive API **server-side**; no Google credentials in the desktop app) |
| GET `meta` | **also members (read-only members + projects)** so a member can propose a task for a PIC | | existing shape |

`activity_type` values used by the client: `task_created task_assigned task_started file_uploaded result_submitted revision_requested task_completed task_proposed task_approved task_rejected`.

### Drive uploads
The desktop client still uploads through `uploads/*` (Supabase storage). Mirroring to the task's Drive folder, storing `drive_file_id` and confirming the upload is the **server's** job; a submission must only succeed after the server confirms the stored file (PRD §8, last paragraph).

## Addendum — Redesign v2 round 3 (status pills, Kirim ke, Quick Menu, PIN & Pilih Workspace)

All additions are optional for the web app: the desktop app degrades gracefully when an endpoint is missing.

| Endpoint | Used by | Notes |
|---|---|---|
| `GET /api/desktop/workspaces` → `{ items: [{ id, name, role: 'leader'\|'management'\|'member', member_count, stats?: { open, revision, unread } }], current_id? }` | Pilih Workspace (once per login) | ≤1 item or any error ⇒ the picker is skipped. |
| `POST /api/desktop/workspaces/select` `{ workspace_id }` | Pilih Workspace → "Lanjutkan" | After success the app calls `refresh_me`; `/me` must return the chosen workspace. |
| `POST /api/desktop/uploads` and `POST /api/desktop/uploads/complete` with `{ folder_id, file_name, file_size }` (instead of `task_id`) | Island "Kirim ke → Folder Drive" | Same presigned-upload pipeline as task uploads; exactly one of `task_id` / `folder_id` is sent. |
| `GET /api/desktop/notifications?unread=1&limit=10` | Status pills | `event_type` is matched by keyword: `revision`→Revisi diminta, `approved`/`completed`→Disetujui, `submitted`/`submission`/`review`→Menunggu review (member) or Review (leader/management), `assign`/`created`/`proposed`→Tugas baru. Anything else → generic notification pill. |
| `/calendar`, `/files` (web routes) | Quick Menu → Kalender, Files via `open_web` | Adjust in `src/bubble.ts` (`qm:calendar`, `qm:files`) if the web routes differ. |

Tauri command change: `upload_file(task_id?: string, folder_id?: string, path)` — exactly one destination is required.
`get_phase` now also returns `profile { display_name, email, workspace_name, role }` (last known user, also while locked).
`CmdError` gained `remaining?: number` (PIN attempts left, `bad_password` only).
