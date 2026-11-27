import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type BubbleState = {
  locked: boolean;
  offline: boolean;
  unread: number;
  activeTasks: number;
  overdueTasks: number;
  phase: string;
};

const island = document.getElementById('bubble') as HTMLButtonElement;
const clock = document.getElementById('island-clock') as HTMLSpanElement;
const taskDot = document.getElementById('task-dot') as HTMLSpanElement;
const taskLabel = document.getElementById('task-label') as HTMLSpanElement;
const unreadBadge = document.getElementById('unread-badge') as HTMLSpanElement;
const offlineDot = document.getElementById('offline-dot') as HTMLSpanElement;

let current: BubbleState = {
  locked: false,
  offline: false,
  unread: 0,
  activeTasks: 0,
  overdueTasks: 0,
  phase: 'locked',
};

function updateClock() {
  clock.textContent = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

function render(state: BubbleState) {
  current = state;
  const hasTasks = state.activeTasks > 0;
  const hasUnread = state.unread > 0;
  const hasActivity = hasTasks || hasUnread;

  island.classList.toggle('is-expanded', hasActivity);
  island.classList.toggle('is-locked', state.locked);
  island.classList.toggle('is-offline', state.offline);
  taskDot.classList.toggle('is-overdue', state.overdueTasks > 0);
  taskDot.hidden = !hasTasks || state.locked;
  taskLabel.hidden = !hasTasks || state.locked;
  taskLabel.textContent = state.overdueTasks > 0
    ? `${state.activeTasks} task · ${state.overdueTasks} terlambat`
    : `${state.activeTasks} task aktif`;

  unreadBadge.hidden = !hasUnread || state.locked;
  unreadBadge.textContent = state.unread > 99 ? '99+' : String(state.unread);
  offlineDot.hidden = !state.offline;

  island.title = state.locked
    ? 'Workspace terkunci'
    : state.offline
      ? 'Workspace offline'
      : hasTasks
        ? `${state.activeTasks} task aktif${state.overdueTasks ? `, ${state.overdueTasks} terlambat` : ''}`
        : hasUnread
          ? `${state.unread} notifikasi belum dibaca`
          : 'Workspace · klik untuk membuka';
  island.setAttribute('aria-label', island.title);
}

updateClock();
window.setInterval(updateClock, 15_000);
render(current);
invoke<BubbleState>('bubble_state').then(render).catch(() => {});
listen<BubbleState>('bubble-state', (event) => render(event.payload));

let down: { x: number; y: number } | null = null;
let dragged = false;
island.addEventListener('mousedown', (event) => {
  if (event.button === 0) {
    down = { x: event.screenX, y: event.screenY };
    dragged = false;
  }
});
window.addEventListener('mousemove', (event) => {
  if (!down || dragged) return;
  if (Math.hypot(event.screenX - down.x, event.screenY - down.y) > 4) {
    dragged = true;
    down = null;
    invoke('bubble_start_drag').catch(() => {});
  }
});
window.addEventListener('mouseup', () => {
  if (down && !dragged) invoke('bubble_toggle').catch(() => {});
  down = null;
});
island.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    invoke('bubble_toggle').catch(() => {});
  }
});
