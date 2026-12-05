import { AVATAR_COLORS } from '../lib/format';
// Tiny DOM helpers for the vanilla-TS island (no React in the always-alive window).
// Rule: user-provided text only ever goes through textContent. innerHTML is used for the static icon strings below.
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export const ICON = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5h4"/>',
  arrow: '<path d="M7 17 17 7M9 7h8v8"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  back: '<path d="M15 6 9 12l6 6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  drop: '<path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M12 4v10M8 10l4 4 4-4"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="4" y="10.5" width="16" height="10" rx="2.5" fill="currentColor" stroke="none"/><path d="M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
} as const;

export function ico(inner: string, size = 16, cls = ''): HTMLSpanElement {
  const w = h('span', 'ico');
  w.style.display = 'inline-flex';
  w.innerHTML = `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  return w;
}

export function initials(name: string): string {
  const i = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  return i || '?';
}
// Same palette as the website's colorFor() — shared constant; avatars are tinted discs with ink initials, like the website dashboard.
const AV = AVATAR_COLORS;
export const avColor = (seed: string) => AV[[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length]!;

export function avatar(name: string, id: string): HTMLSpanElement {
  const a = h('span', 'cx-av', initials(name));
  a.style.background = `${avColor(id || name)}33`;
  a.title = name;
  return a;
}

const hhmm = (d: Date, h24: boolean) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: h24 ? 'h23' : 'h12' }).format(d);
const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();

/** "Hari ini 14:00" / "Besok 09:00" / "3 Des 09:00". */
export function fmtDue(iso: string | null | undefined, h24 = true): string {
  if (!iso) return 'Tanpa deadline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const days = Math.round((dayStart(d) - dayStart(new Date())) / 86400000);
  const t = hhmm(d, h24);
  if (days === 0) return `Hari ini ${t}`;
  if (days === 1) return `Besok ${t}`;
  if (days === -1) return `Kemarin ${t}`;
  return `${d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} ${t}`;
}

export function relTime(iso: string): string {
  const d = new Date(iso);
  const ms = Date.now() - d.getTime();
  if (Number.isNaN(ms)) return '';
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt lalu`;
  const hr = Math.floor(m / 60);
  if (hr < 24) return `${hr} jam lalu`;
  const dd = Math.floor(hr / 24);
  if (dd < 7) return `${dd} hari lalu`;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function fmtSize(n: number | null | undefined): string {
  if (!n) return '';
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && v.trim().length <= 2048;
  } catch {
    return false;
  }
}
