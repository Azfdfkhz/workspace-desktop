/* Injected BEFORE the app loads (page.addInitScript). Replaces the Tauri bridge with an in-page mock so the real
   built UI (dist/) can run in plain Chromium. Every invoke() is recorded in window.__CALLS__ for regression diffing.
   Scenario comes from window.__SCN__ = { phase, theme, role, island, ... } (set by the runner before this script). */
(() => {
  const S = window.__SCN__ || {};
  const now = Date.now(); const H = 3600e3; const D = 24 * H;
  const iso = (ms) => new Date(now + ms).toISOString();
  const ME = {
    user: { id: 'u1', email: 'rina.mahendra@studio.id', display_name: 'Rina Mahendra' }, workspace: { id: 'w1', name: 'Studio Nusantara' },
    role: S.role || 'leader', stats: { open: 7, overdue: 2, in_review: 3, revision: 1, unread: 3 },
  };
  const PROFILE = { display_name: ME.user.display_name, email: ME.user.email, workspace_name: ME.workspace.name, role: ME.role };
  const P = (id, name) => ({ user_id: id, display_name: name });
  const TASKS = [
    { id: 't1', title: 'Revisi poster kampanye Ramadan', status: 'revision', priority: 'high', due_at: iso(-5 * H), overdue: true, project: { id: 'p1', name: 'Kampanye Q4' }, assignees: [P('u2', 'Dimas Pratama')], progress: { done: 2, total: 5 } },
    { id: 't2', title: 'Susun laporan keuangan bulanan', status: 'in_progress', priority: 'urgent', due_at: iso(3 * H), overdue: false, project: { id: 'p2', name: 'Operasional' }, assignees: [P('u1', 'Rina Mahendra'), P('u3', 'Sari Wulandari')], progress: { done: 1, total: 4 } },
    { id: 't3', title: 'Review desain landing page', status: 'in_review', priority: 'medium', due_at: iso(1 * D), overdue: false, project: { id: 'p1', name: 'Kampanye Q4' }, assignees: [P('u2', 'Dimas Pratama')], progress: null },
    { id: 't4', title: 'Riset kompetitor aplikasi mobile', status: 'todo', priority: 'low', due_at: iso(4 * D), overdue: false, project: null, assignees: [P('u3', 'Sari Wulandari')], progress: null },
    { id: 't5', title: 'Update dokumentasi API v2', status: 'not_started', priority: 'medium', due_at: null, overdue: false, project: { id: 'p2', name: 'Operasional' }, assignees: [], progress: null },
    { id: 't6', title: 'Kirim invoice klien Maret', status: 'completed', priority: 'medium', due_at: iso(-2 * D), overdue: false, project: { id: 'p2', name: 'Operasional' }, assignees: [P('u1', 'Rina Mahendra')], progress: null },
  ];
  const detail = (id) => {
    const t = TASKS.find((x) => x.id === id) || TASKS[0];
    return { ...t, description: 'Perbarui materi sesuai catatan terakhir dari klien.\nPastikan ukuran ekspor sesuai panduan brand.', start_at: null, created_at: iso(-3 * D),
      checklist: [{ id: 'c1', title: 'Ganti palet warna', done: true }, { id: 'c2', title: 'Perbaiki tipografi judul', done: false }, { id: 'c3', title: 'Ekspor PNG & PDF', done: false }],
      references: [{ id: 'r1', source_type: 'supabase', file_name: 'brief-klien.pdf', mime_type: 'application/pdf', file_size: 245760, external_url: null, text_preview: null }],
      comments: [{ id: 'm1', author: 'Dimas Pratama', body: 'Sudah saya cek, tinggal tipografi.', created_at: iso(-4 * H) }],
      latest_submission: t.status === 'in_review' ? { id: 's1', number: 2, message: 'Versi kedua sudah termasuk revisi.', submitted_at: iso(-3 * H), submitted_by_name: 'Dimas Pratama', attachments: [{ id: 'a1', source_type: 'supabase', file_name: 'landing-v2.png', mime_type: 'image/png', file_size: 1200000, external_url: null, text_preview: null }] } : null,
      latest_review: t.status === 'revision' ? { decision: 'revision_requested', feedback: 'Warna judul masih kurang kontras.', reviewed_at: iso(-6 * H), reviewer_name: 'Bima Santoso' } : null,
      allowed_status: ['todo', 'in_progress', 'cancelled'], can_submit: ['in_progress', 'revision'].includes(t.status), can_review: t.status === 'in_review', can_revise_own: false };
  };
  const NOTIFS = [
    { id: 'n1', event_type: 'task_revision', title: 'Revisi diminta: Revisi poster kampanye Ramadan', resource_type: 'task', resource_id: 't1', read_at: null, created_at: iso(-20 * 60e3) },
    { id: 'n2', event_type: 'task_assigned', title: 'Tugas baru: Update dokumentasi API v2', resource_type: 'task', resource_id: 't5', read_at: null, created_at: iso(-3 * H) },
    { id: 'n3', event_type: 'task_approved', title: 'Disetujui: Kirim invoice klien Maret', resource_type: 'task', resource_id: 't6', read_at: iso(-1 * D), created_at: iso(-1 * D) },
  ];
  const ACTS = { items: [
    { id: 'ac1', event_type: 'task_created', created_at: iso(-30 * 60e3), actor_name: 'Bima Santoso', task: { id: 't5', title: 'Update dokumentasi API v2' }, summary: 'membuat tugas' },
    { id: 'ac2', event_type: 'task_submitted', created_at: iso(-3 * H), actor_name: 'Dimas Pratama', task: { id: 't3', title: 'Review desain landing page' }, summary: 'mengirim hasil' },
  ], next_cursor: null };
  const SETTINGS = {
    server_url: 'https://workspace.studio.id', theme: S.theme || 'light', bubble_pos: null, bubble_visible: true, start_expanded: false, notif_show_detail: true,
    shortcuts: { toggle: { key: 'Ctrl+Home', enabled: true }, quick_create: { key: 'Ctrl+Shift+N', enabled: true }, lock: { key: 'Ctrl+Shift+L', enabled: true }, open_app: { key: 'Ctrl+Shift+O', enabled: false }, close_floating: { key: 'Ctrl+Shift+W', enabled: false } },
    island: Object.assign({ behavior: 'auto', show_clock: true, show_task_indicator: true, show_notification_count: true, animation_enabled: false, expand_on_hover: true, clock_24h: true,
      display_mode: 'island', always_on_top: true, auto_collapse: false, auto_collapse_delay: 20, opacity: 1, expanded_width: 580, expanded_height: 540, stealth: false }, S.island || {}),
    window: { position: null, size: null, snap_enabled: true, last_monitor: null },
  };
  let phase = S.phase || 'ready';
  const deep = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) { a[k] = deep(a[k] || {}, b[k]); } else a[k] = b[k]; } return a; };
  const err = (code, message, extra) => Object.assign({ code, message }, extra || {});
  const calls = (window.__CALLS__ = []);
  const listeners = {}; let cbId = 1; const cbs = {};

  function route(method, path, body) {
    const u = new URL(path, 'http://x'); const p = u.pathname; const q = u.searchParams;
    if (method === 'GET' && p === '/api/desktop/tasks') {
      let items = TASKS.slice(); const st = (q.get('status') || '').split(',').filter(Boolean);
      if (st.length) items = items.filter((t) => st.includes(t.status));
      const s = (q.get('q') || '').toLowerCase(); if (s) items = items.filter((t) => t.title.toLowerCase().includes(s));
      return { items: items.slice(0, Number(q.get('limit') || 30)), has_more: false };
    }
    let m;
    if ((m = p.match(/^\/api\/desktop\/tasks\/([^/]+)$/)) && method === 'GET') return detail(m[1]);
    if (method === 'GET' && p === '/api/desktop/notifications') return { items: NOTIFS, unread_count: NOTIFS.filter((n) => !n.read_at).length };
    if (method === 'GET' && p === '/api/desktop/meta') return { members: [{ user_id: 'u2', display_name: 'Dimas Pratama', email: 'dimas@studio.id' }, { user_id: 'u3', display_name: 'Sari Wulandari', email: 'sari@studio.id' }], projects: [{ id: 'p1', name: 'Kampanye Q4' }, { id: 'p2', name: 'Operasional' }] };
    if (method === 'GET' && p === '/api/desktop/activities') return ACTS;
    if (method === 'GET' && p === '/api/desktop/sheets') return { drive_connected: false, items: [] };
    if (method === 'GET' && p === '/api/desktop/workspaces') { if (S.picker) return { items: [{ id: 'w1', name: 'Studio Nusantara', role: 'leader', member_count: 12, stats: { open: 7, revision: 1, unread: 3 } }, { id: 'w2', name: 'Tim Produk Alfa', role: 'member', member_count: 5, stats: { open: 2, revision: 0, unread: 0 } }], current_id: 'w1' }; throw err('not_found', 'tidak ada'); }
    if (method === 'POST' && p === '/api/desktop/tasks') return { id: 't-new', status: 'todo' };
    if (method === 'POST' && p === '/api/desktop/submissions') return { submission_id: 's-new' };
    return { ok: true };
  }

  const handlers = {
    get_phase: () => ({ phase, settings: SETTINGS, lockout_seconds: S.lockout || 0, me: phase === 'ready' ? ME : null, profile: phase === 'setup' ? null : PROFILE }),
    refresh_me: () => ME, bubble_state: () => ({}),
    api_request: ({ method, path, body }) => route(method, path, body),
    unlock: ({ password }) => { if (password === '123456') { phase = 'login'; return { phase }; } throw err('bad_password', 'PIN salah', { remaining: 4 }); },
    ws_login_password: () => { phase = 'ready'; return ME; }, ws_otp_send: () => ({}), ws_otp_verify: () => { phase = 'ready'; return ME; }, ws_logout: () => { phase = 'login'; return {}; },
    check_server: () => ({ ok: true }), setup_create_password: () => ({ recovery_code: 'ABCD-EFGH-JKLM-NPQR' }),
    save_settings: ({ patch }) => { deep(SETTINGS, patch); return SETTINGS; }, get_settings: () => SETTINGS,
    set_shortcuts: () => ({ results: [] }), test_shortcut: () => ({ ok: true }),
    pick_file: () => ({ path: '/home/rina/Dokumen/poster-final.pdf', name: 'poster-final.pdf', size: 482304 }), upload_file: () => ({ version_id: 'v1', file_name: 'poster-final.pdf' }),
    pending_drop: () => null, reconnect_backend: () => ({ ok: true, latency_ms: 42 }), clear_cache: () => ({ cleared_bytes: 20480 }),
    run_diagnostics: () => ({ items: [{ name: 'Backend', status: 'ok', detail: 'Terhubung' }, { name: 'Shortcut', status: 'warn', detail: 'Ctrl+Shift+O nonaktif' }] }),
    export_logs: () => ({ path: '/tmp/logs.txt' }), app_version: () => ({ app: '0.1.0', tauri: '2.1' }), island_resize: ({ width, height }) => ({ width, height }),
    regenerate_recovery: () => ({ recovery_code: 'WXYZ-1234-5678-ABCD' }), change_password: () => ({}), recover_reset: () => ({ recovery_code: 'NEW1-NEW2-NEW3-NEW4' }),
    lock_now: () => { phase = 'locked'; return {}; },
  };

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    transformCallback(cb) { const id = cbId++; cbs[id] = cb; return id; },
    unregisterCallback(id) { delete cbs[id]; },
    convertFileSrc: (p) => p,
    async invoke(cmd, args) {
      if (cmd === 'plugin:event|listen') { (listeners[args.event] = listeners[args.event] || []).push(args.handler); return args.handler; }
      if (cmd === 'plugin:event|unlisten') return null;
      calls.push({ cmd, args: args ? JSON.parse(JSON.stringify(args)) : null });
      if (cmd in handlers) { const r = handlers[cmd](args || {}); return r === undefined ? {} : r; }
      return {};
    },
  };
  /** Runner helper: fire a Tauri event into the page (e.g. bubble-state for the island). */
  window.__emit = (event, payload) => (listeners[event] || []).forEach((id) => cbs[id] && cbs[id]({ event, id: 0, payload }));
  window.__BUBBLE_STATE = (over) => Object.assign({ locked: false, offline: false, unread: 3, phase: 'ready', activeTasks: 5, overdueTasks: 2, inReview: 3, revision: 1,
    nextDue: iso(3 * H), lastUpdated: now, people: ['RM', 'DP', 'SW'], peopleMore: 2, island: SETTINGS.island }, over || {});
})();
