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
| POST `drive-upload` | Bearer | `{task_id,file_name,file_size,mime_type?}` | `{token}` · 409 `drive_not_connected` |
| PUT `drive-upload` | Bearer + `x-upload-token`, `x-start` | bytes (≤ 8 MB, desktop 4 MB); kosong = tanya posisi | `{done:false,next}` / `{done:true,receipt}` |
| POST `drive-upload/complete` | Bearer | `{task_id,receipt}` | `{version_id,file_name}` |
| POST `submissions` | Bearer | `{task_id,message?,text?,link?,version_ids?:string[]}` | `{submission_id}` |

**Upload utama = Google Drive** (`drive-upload`, resumable per 4 MB lewat Next.js yang meneruskan ke Google; semua jenis dan ukuran file; `…/complete` → `version_id` → `POST submissions`). Bila `POST drive-upload` menjawab `drive_not_connected`, desktop memakai alur cadangan di bawah (maks 10 MB).

File upload cadangan (tidak lewat Next.js, menghindari limit body serverless): `POST uploads` → klien `PUT upload_url` (header `Content-Type: mime_type`, body = bytes, streaming + progress) langsung ke Supabase Storage → `POST uploads/complete` → kumpulkan `version_id` → `POST submissions`.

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
## Parity with team-workspace (web is the source of truth)
The island only uses endpoints that exist in the web app. The earlier PRD v2 inventions (member proposals / `pending_approval`,
`tasks/:id/approval`, `tasks/:id/references`, `drive/folders`) were removed; `docs/backend/prd-v2.sql` is obsolete and must not be applied.

Rules copied from the web: only Leader/Management create tasks; status names Belum mulai · To do · Dikerjakan · Direview · Revisi · Selesai · Dibatalkan;
"Tugas Saya" tabs Hari ini / Minggu ini / Nanti / Semua aktif / Selesai (WIB); deadline from the form is read as WIB; every status change, submit and review
returns `sheet_warning` when the task is linked to a Google Sheet and the row could not be updated (the change itself is saved).

### Added to the desktop API (web repo, `src/app/api/desktop/`)
| Method/path | Auth | Notes |
|---|---|---|
| GET `activities` | Bearer | `type?` (`created`\|`status`\|`submit`\|`review`\|`comment`\|`edit`) `cursor?` (ISO `created_at`) `limit(≤50,def 20)` → `{items:[{id,event_type,created_at,actor_name,task{id,title}\|null,summary}],next_cursor}`; same data/wording as the web Activity page |
| GET `sheets` | leader/mgmt | `{drive_connected,items:[{id,title,doc_type}]}` — Google Sheets in the Dokumen list |
| GET `sheets/preview` | leader/mgmt | `doc` `tab?` `table?` → `{ok:true,tabs,tab,tables,table,ready,recognized,row,note}` or `{ok:false,error}` (same as the web "Simpan ke Spreadsheet" preview) |
| POST `tasks` | leader/mgmt | now also accepts `sheet:{doc_id,tab,table?}`; response `{id,sheet_warning}` |
| GET `tasks` / `tasks/:id` | Bearer | `TaskSummary` gains `progress {done,total}\|null` and `updated_at`; `scope=all&status=...` for leader/mgmt |

Already existing and now used by the island: `tasks/:id/comments`, `tasks/:id/checklist/:itemId`, `tasks/:id/revise` (Leader "Buka Revisi"), `tasks/:id/status` (manual status).


---
## Timer Focus (desktop ⇄ web)

**Sumber kebenaran = route website** (`team-workspace`: `src/app/api/desktop/timer/**`, `CHANGES-timer-idle.md`, migrasi 0011 + 0013). Desktop tidak menduplikasi aturannya.

| Method path | Body | Respons |
|---|---|---|
| GET `/api/desktop/timer` | – | `{ active: {id, task_id, task_title, kind, started_at, last_seen_at, confirmed_at, task_focus_seconds} \| null, rules: {heartbeat_seconds, active_window_seconds, idle_close_minutes, ask_after_minutes, max_unconfirmed_hours} }` |
| POST `/timer/start` | `{task_id}` | `{ok, session_id}` — hanya PIC tugas; status tugas otomatis jadi "Dikerjakan"; menutup timer lain |
| POST `/timer/break` | `{}` | `{ok}` — istirahat di tugas yang sama (butuh sesi fokus berjalan) |
| POST `/timer/pause` | `{at?: ISO}` | `{ok}` — `at` = "jeda sejak" (dijepit server) |
| POST `/timer/stop` | `{}` | `{ok}` |
| POST `/timer/heartbeat` | `{active}` | `{ok, open}` — `open:false` = sesi sudah ditutup server |
| GET `/timer/sessions` | – | `{ sessions[], reference, task_focus_seconds, server_time }` untuk "Sesi hari ini" (kini ikut di zip website) |

Jam = `task_focus_seconds` (fokus selesai pada tugas) + sesi berjalan untuk fokus; istirahat = hanya sesi istirahat (sama dengan `TimerCard` website).

Semua route aksi hanya menjawab `{ok}`, jadi `lib/timeapi.ts` membaca ulang state setelah tiap aksi. Aturan angka dibaca dari `rules`, tidak di-hardcode.
`end_reason = 'auto'` ⇒ server menutup sendiri (idle di heartbeat terakhir / limit di konfirmasi + 4 jam); UI menampilkan notifikasi + **Lanjutkan**.

### Heartbeat (Rust, `src-tauri/src/timer.rs`)
- Loop every 60 s while `phase = ready` **and** a session runs. The panel can be closed (its WebView is destroyed), so this cannot live in React.
- `active = true` iff Windows reports mouse/keyboard input within `rules.active_window_seconds` (`GetLastInputInfo`). Other OS: always `true` (idle unknown).
- First tick after login reads `GET timer` once (also the rules) so a session that survived an app restart keeps its heartbeat.
- `{open:false}` in the heartbeat reply ⇒ emits `time-changed`; the UI re-reads state.
- Coming back from an idle spell ≥ `rules.ask_after_minutes` (90) emits `time-idle-return {since}` and heartbeats stay `active:false` until answered: **Masih dikerjakan** (`heartbeat {active:true}` + `time_idle_clear`) or **Jeda sejak HH.MM** (`timer/pause {at}`).

### New IPC / events
`time_track(running)` · `time_idle_pending() → epoch_s|null` · `time_idle_clear()` · `time_notify()` (broadcasts `time-changed` after any start/pause/break/finish so the island re-reads). Events: `time-changed {running}`, `time-idle-return {since}`.

### Island & Bubble (stage 3)
The island mirrors `GET timer` (+ `timer/sessions`) (on boot/unlock, on `time-changed`, and once a minute as a safety net) and sends `start`/`pause` itself. Compact capsule `● title 01:24:36` (Istirahat: `Istirahat 04:12 [Kembali bekerja]`), a "Timer" tab first in the hover preview, and in bubble mode the orb shows `mm:ss` (`h:mm` from 1 h), sand-colored while resting; clicking it opens the Focus panel (Jeda / Istirahat / Buka Focus Workspace).


---
## Riwayat waktu (Work History · Time Spreadsheet · Insights) — usulan route baru, `website-patch/`

Belum ada di website; file ada di `website-patch/src/app/api/desktop/timer/`. Memakai fungsi web yang sama (`lib/waktu`, `lib/waktu-data`), tanpa migrasi.

| Method path | Auth | Body / Query | Response |
|---|---|---|---|
| GET `timer/history` | Bearer (data milik sendiri, RLS) | `from`, `to` = `YYYY-MM-DD` (WIB; default Senin pekan ini..hari ini; maks 366 hari) · `format=csv` | `{from,to,label,server_time,truncated,sessions[{id,task_id,kind,title,project,stage,started_at,ended_at,end_reason,seconds}],days[{date,focus,rest,sessions}],stats{avg_focus_per_active_day,total_focus,total_rest,sessions,active_days},stages[{stage,tasks,avg_focus}],rows[{date,task_id,title,project,stage,focus,rest,last_at}]}` · dengan `format=csv`: `{filename,csv}` |
| DELETE `timer/sessions/:id` | Bearer | – | `{ok:true}` · 409 bila sesi masih berjalan atau bukan milik sendiri |

Angka (rata-rata fokus hanya pada hari yang punya fokus, sesi dihitung pada hari WIB saat DIMULAI, tahap = judul sebelum " — ") dihitung server dengan kode web, bukan di klien.
`truncated=true` bila rentang mencapai 1000 sesi (batas `sesiRentang`).
