import { useEffect, useState } from 'react';
import { on } from '../lib/ipc';

type Hint = { left: boolean; right: boolean; top: boolean; bottom: boolean };
const NONE: Hint = { left: false, right: false, top: false, bottom: false };

/** Highlights the screen edge(s) the panel will snap to when released (PRD FR-02B). Rust sends `snap-hint` while dragging. */
export function SnapIndicator() {
  const [hint, setHint] = useState<Hint>(NONE);
  useEffect(() => {
    const un = on<Hint>('snap-hint', setHint);
    return () => { un.then((f) => f()).catch(() => {}); };
  }, []);
  return (
    <div className="snap-hints" aria-hidden>
      {(['left', 'right', 'top', 'bottom'] as const).map((k) => <i key={k} className={`snap-edge snap-${k} ${hint[k] ? 'on' : ''}`} />)}
    </div>
  );
}
