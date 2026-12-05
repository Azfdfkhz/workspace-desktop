import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal DOM & Tauri mocks so bubble.ts can be exercised under Vitest's node environment.
type Listener = (e: { payload?: unknown }) => void;

class MockClassList {
  private set = new Set<string>();
  toggle(cls: string, force?: boolean) {
    if (force === undefined) {
      if (this.set.has(cls)) { this.set.delete(cls); return false; }
      this.set.add(cls); return true;
    }
    if (force) this.set.add(cls); else this.set.delete(cls);
    return force;
  }
  contains(cls: string) { return this.set.has(cls); }
  add(...clss: string[]) { clss.forEach((c) => this.set.add(c)); }
  remove(...clss: string[]) { clss.forEach((c) => this.set.delete(c)); }
}

class MockEl {
  tagName: string;
  id = '';
  className = '';
  classList = new MockClassList();
  children: MockEl[] = [];
  parentElement: MockEl | null = null;
  textContent = '';
  innerHTML = '';
  title = '';
  type = '';
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  style: Record<string, string> = Object.assign(
    { width: '140px', height: '44px', transition: '' } as Record<string, string>,
    {
      setProperty(this: Record<string, string>, k: string, v: string) { this[k] = v; },
    },
  );
  private listeners = new Map<string, ((e: unknown) => void)[]>();

  constructor(tag = 'div') { this.tagName = tag.toUpperCase(); }
  set class(v: string) { this.className = v; }
  get childElementCount() { return this.children.length; }
  get offsetWidth() { return 0; }
  append(...nodes: (MockEl | string)[]) {
    for (const n of nodes) {
      if (typeof n !== 'string') { n.parentElement = this; this.children.push(n); }
    }
  }
  replaceChildren(...nodes: MockEl[]) {
    this.children = [];
    this.append(...nodes);
  }
  contains(node: unknown): boolean {
    if (node === this) return true;
    return this.children.some((c) => c === node || c.contains(node));
  }
  querySelectorAll() { return []; }
  closest<T = MockEl>(): T | null { return null; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  addEventListener(ev: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(ev) ?? [];
    arr.push(fn);
    this.listeners.set(ev, arr);
  }
  dispatch(ev: string, payload: unknown = {}) {
    (this.listeners.get(ev) ?? []).forEach((fn) => fn(payload));
  }
  getBoundingClientRect() {
    if (this.classList.contains('open')) return { width: 629, height: 132 };
    if (this.classList.contains('bm')) return { width: 52, height: 52 };
    return { width: 156, height: 44 };
  }
  blur() {}
}

describe('Dynamic Island & Floating Bubble (bubble.ts)', () => {
  let bubbleEl: MockEl;
  let liveEl: MockEl;
  let invokeMock: ReturnType<typeof vi.fn>;
  let eventHandlers: Map<string, Listener[]>;
  let winListeners: Map<string, ((e: unknown) => void)[]>;
  let centerMock: {
    root: MockEl;
    show: ReturnType<typeof vi.fn>;
    openNew: ReturnType<typeof vi.fn>;
    hide: ReturnType<typeof vi.fn>;
    refreshChrome: ReturnType<typeof vi.fn>;
    drop: ReturnType<typeof vi.fn>;
    paste: ReturnType<typeof vi.fn>;
    setDragOver: ReturnType<typeof vi.fn>;
    back: ReturnType<typeof vi.fn>;
    size: ReturnType<typeof vi.fn>;
    busy: ReturnType<typeof vi.fn>;
  };

  const defaultState = {
    locked: false,
    offline: false,
    unread: 2,
    phase: 'ready',
    activeTasks: 3,
    overdueTasks: 0,
    inReview: 1,
    revision: 0,
    nextDue: null,
    lastUpdated: null,
    people: ['AB'],
    peopleMore: 0,
    island: {
      behavior: 'auto',
      show_clock: true,
      show_task_indicator: true,
      show_notification_count: true,
      animation_enabled: true,
      expand_on_hover: true,
      clock_24h: true,
      display_mode: 'island',
      always_on_top: true,
      auto_collapse: true,
      auto_collapse_delay: 20,
      opacity: 1,
      expanded_width: 580,
      expanded_height: 540,
      stealth: false,
    },
  };

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();

    bubbleEl = new MockEl('div');
    bubbleEl.id = 'bubble';
    liveEl = new MockEl('div');
    liveEl.id = 'live';
    eventHandlers = new Map();
    winListeners = new Map();

    invokeMock = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'bubble_state') return defaultState;
      if (cmd === 'island_resize') return { width: args?.width, height: args?.height };
      if (cmd === 'island_drop') return { files: 1, link: false, skipped: 0 };
      return {};
    });

    centerMock = {
      root: new MockEl('div'),
      show: vi.fn(),
      openNew: vi.fn(),
      hide: vi.fn(),
      refreshChrome: vi.fn(),
      drop: vi.fn(async () => true),
      paste: vi.fn(() => true),
      setDragOver: vi.fn(),
      back: vi.fn(() => false),
      size: vi.fn(() => ({ w: 580, h: 480 })),
      busy: vi.fn(() => false),
    };

    const g = globalThis as unknown as Record<string, unknown>;
    g.window = {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      matchMedia: () => ({ matches: false, addEventListener: vi.fn() }),
      screen: { availWidth: 1366, availHeight: 768 },
      addEventListener: (ev: string, fn: (e: unknown) => void) => {
        const arr = winListeners.get(ev) ?? [];
        arr.push(fn);
        winListeners.set(ev, arr);
      },
    };
    g.document = {
      getElementById: (id: string) => (id === 'bubble' ? bubbleEl : liveEl),
      createElement: (tag: string) => new MockEl(tag),
      fonts: { ready: Promise.resolve() },
      activeElement: null,
      // bubble.ts applies the theme on <html data-theme>; the hand-rolled DOM mock never had one (pre-existing failure).
      documentElement: { dataset: {} as Record<string, string> },
      body: new MockEl('body'),
    };
    g.getComputedStyle = (el: MockEl) => ({
      width: el.style.width || '156px',
      height: el.style.height || '44px',
    });
    g.requestAnimationFrame = (cb: () => void) => { cb(); return 1; };

    vi.doMock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
    vi.doMock('@tauri-apps/api/event', () => ({
      listen: vi.fn(async (ev: string, cb: Listener) => {
        const arr = eventHandlers.get(ev) ?? [];
        arr.push(cb);
        eventHandlers.set(ev, arr);
        return () => {};
      }),
    }));
    vi.doMock('./island/center', () => ({ createCenter: () => centerMock }));

    await import('./bubble');
    await vi.advanceTimersByTimeAsync(10);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  const emitEvent = (name: string, payload: unknown) => {
    (eventHandlers.get(name) ?? []).forEach((fn) => fn({ payload }));
  };

  it('performs initial boot measurement and calls island_resize', () => {
    expect(invokeMock).toHaveBeenCalledWith('bubble_state');
    expect(invokeMock).toHaveBeenCalledWith('island_resize', { width: 156 + 24, height: 44 + 22 });
  });

  it('expands on hover and delays window shrink on mouseleave until animation finishes', async () => {
    bubbleEl.dispatch('mouseenter');
    await vi.advanceTimersByTimeAsync(150);
    expect(bubbleEl.classList.contains('open')).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith('island_resize', { width: 629 + 24, height: 132 + 22 });

    invokeMock.mockClear();
    bubbleEl.dispatch('mouseleave');
    await vi.advanceTimersByTimeAsync(330);
    expect(bubbleEl.classList.contains('open')).toBe(false);
    // Window must NOT shrink before the 460ms transition completes
    expect(invokeMock).not.toHaveBeenCalledWith('island_resize', expect.anything());

    await vi.advanceTimersByTimeAsync(470);
    expect(invokeMock).toHaveBeenCalledWith('island_resize', { width: 156 + 24, height: 44 + 22 });
  });

  it('handles island-shortcut toggle, quick_create, and collapse without opening main app', async () => {
    emitEvent('island-shortcut', { action: 'toggle' });
    expect(centerMock.show).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith('island_focus');
    expect(invokeMock).not.toHaveBeenCalledWith('panel_open', expect.anything());

    emitEvent('island-shortcut', { action: 'toggle' });
    expect(centerMock.hide).toHaveBeenCalledTimes(1);

    emitEvent('island-shortcut', { action: 'quick_create' });
    expect(centerMock.show).toHaveBeenCalledTimes(2);
    expect(centerMock.openNew).toHaveBeenCalledTimes(1);
    expect(invokeMock).not.toHaveBeenCalledWith('panel_open', expect.anything());

    emitEvent('island-shortcut', { action: 'collapse' });
    expect(centerMock.hide).toHaveBeenCalledTimes(2);
  });

  it('keeps quick_create blocked from opening main panel when locked', () => {
    emitEvent('bubble-state', { ...defaultState, locked: true });
    invokeMock.mockClear();
    emitEvent('island-shortcut', { action: 'quick_create' });
    expect(centerMock.show).not.toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalledWith('panel_open', expect.anything());
  });

  it('supports Floating Bubble mode (bm) and routes drag-drop correctly', async () => {
    emitEvent('bubble-state', {
      ...defaultState,
      island: { ...defaultState.island, display_mode: 'bubble' },
    });
    expect(bubbleEl.classList.contains('bm')).toBe(true);

    emitEvent('tauri://drag-drop', { paths: ['/tmp/report.pdf'] });
    await vi.advanceTimersByTimeAsync(10);
    expect(invokeMock).toHaveBeenCalledWith('island_drop', { paths: ['/tmp/report.pdf'], link: null });

    emitEvent('island-shortcut', { action: 'expand' });
    emitEvent('tauri://drag-drop', { paths: ['/tmp/a.pdf'] });
    expect(centerMock.drop).toHaveBeenCalledWith(['/tmp/a.pdf']);
  });
});
