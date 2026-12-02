// Inline SVG icons for the island / bubble (stroke icons use currentColor; filled ones carry their own colors).
export const I = {
  chevDown: '<path d="m6 9 6 6 6-6"/>',
  chevLeft: '<path d="m15 6-6 6 6 6"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  upload: '<path d="M12 16V5"/><path d="m7.5 9.5 4.5-4.5 4.5 4.5"/><path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4"/><path d="M5 3.5V7.5h4"/><path d="M4 13a8 8 0 0 0 14.5 4"/><path d="M19 20.5V16.5h-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  warn: '<path d="M12 3.5 2.8 19.5h18.4Z"/><path d="M12 10v4.5"/><path d="M12 17.2h.01"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  arrowUR: '<path d="M7 17 17 7M9 7h8v8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5h4"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/>',
  newTask: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>',
  app: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M3.5 9h17"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.2A9.7 9.7 0 0 1 12 5c5 0 8.5 4.5 9.5 7a13 13 0 0 1-2.6 3.8M6.5 6.6A13 13 0 0 0 2.5 12c1 2.5 4.5 7 9.5 7 1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  island: '<rect x="3" y="7" width="18" height="10" rx="5"/>',
  minus: '<path d="M6 12h12"/>',
  send: '<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4Z"/>',
  clip: '<rect x="5.5" y="4.5" width="13" height="16" rx="2.5"/><path d="M9 4.5h6v3H9z"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  swap: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  lockOpen: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 7.5-1.9"/>',
};

export const fill = {
  prev: '<path d="M6 5.5v13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M19 6.2v11.6a.6.6 0 0 1-.95.5L9.7 12.5a.6.6 0 0 1 0-1l8.35-5.8a.6.6 0 0 1 .95.5Z" fill="currentColor"/>',
  next: '<path d="M18 5.5v13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M5 6.2v11.6a.6.6 0 0 0 .95.5l8.35-5.8a.6.6 0 0 0 0-1L5.95 5.7a.6.6 0 0 0-.95.5Z" fill="currentColor"/>',
  play: '<path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8Z" fill="currentColor"/>',
  pause: '<rect x="6" y="4.5" width="4.4" height="15" rx="1.4" fill="currentColor"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="1.4" fill="currentColor"/>',
  grid: '<rect x="3.2" y="3.2" width="7.6" height="7.6" rx="2.2" fill="currentColor"/><rect x="13.2" y="3.2" width="7.6" height="7.6" rx="2.2" fill="currentColor"/><rect x="3.2" y="13.2" width="7.6" height="7.6" rx="2.2" fill="currentColor"/><rect x="13.2" y="13.2" width="7.6" height="7.6" rx="2.2" fill="currentColor"/>',
  // Quick Menu tiles (their own colors, as in the design)
  files: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7l1 1.1c.4.4.9.7 1.5.7H18.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z" fill="#3B82F6"/>',
  tools: '<path d="M13.6 2.5 4.8 13.4a.8.8 0 0 0 .62 1.3H10l-1.2 6.4a.5.5 0 0 0 .9.38l8.9-11a.8.8 0 0 0-.62-1.3H13l1.3-6.3a.5.5 0 0 0-.9-.38Z" fill="#F59E0B"/>',
  media: '<circle cx="12" cy="12" r="10" fill="#1B2420"/><path d="M10 8.2v7.6a.6.6 0 0 0 .9.5l6.2-3.8a.6.6 0 0 0 0-1l-6.2-3.8a.6.6 0 0 0-.9.5Z" fill="#fff"/>',
  notes: '<path d="M6.5 3h7.2a2 2 0 0 1 1.4.6l3.3 3.3a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="#F5B83D"/><path d="M8 11.5h8M8 14.5h8M8 17.5h5" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M15 4.5v5M9 14.5v5" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>',
  dots: '<circle cx="5.5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor"/>',
};

/** Workspace logo: green bar + green / brown chevron arms. */
export const LOGO = `<svg class="logo" viewBox="0 0 40 40" aria-hidden="true">
<defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5EC48C"/><stop offset="1" stop-color="#2F8F5B"/></linearGradient></defs>
<rect x="3" y="5" width="8.5" height="30" rx="4.25" fill="url(#lg)"/>
<path d="M17.5 19.2 29.6 6.4" stroke="#3FA56F" stroke-width="8.2" stroke-linecap="round" fill="none"/>
<path d="M17.8 21.6 29.4 34" stroke="#8A5A3B" stroke-width="8.2" stroke-linecap="round" fill="none"/>
</svg>`;

export function svgIcon(inner: string, size: number, cls = '', stroke = 2): HTMLElement {
  const w = document.createElement('span');
  w.style.display = 'inline-flex';
  w.innerHTML = `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  return w;
}
export function logoEl(size = 28): HTMLElement {
  const w = document.createElement('span');
  w.style.display = 'inline-flex';
  w.innerHTML = LOGO;
  const s = w.firstElementChild as SVGElement;
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  return w;
}
