import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type S = { locked: boolean; offline: boolean; unread: number; phase: string };
const el = document.getElementById('bubble') as HTMLDivElement;
el.style.cssText = 'position:relative;width:56px;height:56px;margin:4px;border-radius:50%;background:#477967;box-shadow:0 2px 8px rgba(0,0,0,.3);cursor:pointer;display:flex;align-items:center;justify-content:center;color:#fff;font:700 24px system-ui,sans-serif';
const logo = document.createElement('span');
const badge = document.createElement('span');
badge.style.cssText = 'position:absolute;top:-2px;right:-2px;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:9px;background:#bd665c;color:#fff;font:600 11px/18px system-ui,sans-serif;text-align:center;display:none';
const dot = document.createElement('span');
dot.style.cssText = 'position:absolute;bottom:2px;right:2px;width:12px;height:12px;border-radius:50%;background:#b98545;border:2px solid #fff;display:none';
el.append(logo, badge, dot);

function render(s: S) {
  logo.textContent = s.locked ? '🔒' : 'W';
  logo.style.fontSize = s.locked ? '20px' : '24px';
  badge.style.display = s.unread > 0 && !s.locked ? 'block' : 'none';
  badge.textContent = s.unread > 99 ? '99+' : String(s.unread);
  dot.style.display = s.offline ? 'block' : 'none';
  el.title = s.locked ? 'Workspace (terkunci)' : s.offline ? 'Workspace (offline)' : s.unread ? `Workspace · ${s.unread} notifikasi baru` : 'Workspace';
  el.setAttribute('aria-label', el.title);
}
render({ locked: false, offline: false, unread: 0, phase: 'locked' });
invoke<S>('bubble_state').then(render).catch(() => {});
listen<S>('bubble-state', (e) => render(e.payload));

let down: { x: number; y: number } | null = null;
let dragged = false;
el.addEventListener('mousedown', (e) => { if (e.button === 0) { down = { x: e.screenX, y: e.screenY }; dragged = false; } });
window.addEventListener('mousemove', (e) => {
  if (!down || dragged) return;
  if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 4) { dragged = true; down = null; invoke('bubble_start_drag').catch(() => {}); }
});
window.addEventListener('mouseup', () => { if (down && !dragged) invoke('bubble_toggle').catch(() => {}); down = null; });
el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); invoke('bubble_toggle').catch(() => {}); } });
