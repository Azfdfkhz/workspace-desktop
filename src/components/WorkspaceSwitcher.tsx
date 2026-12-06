import { useState } from 'react';
import { errMsg, ipc, type Me, type WorkspaceList } from '../lib/ipc';
import { ErrorBox, useBusy } from '../ui';
import Icon from './Icon';

const ROLE: Record<string, string> = { leader: 'Leader', management: 'Management', member: 'Member' };

/** In-app workspace switcher. Uses the same two calls as the post-login picker (GET workspaces, POST workspaces/select).
 *  Those endpoints are not listed in CONTRACT.md yet (see docs/parity/API_COVERAGE.md). */
export function WorkspaceSwitcher({ me, onSwitched, children }: { me: Me; onSwitched: (m: Me) => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<WorkspaceList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useBusy();

  const toggle = () => {
    const next = !open; setOpen(next); setErr(null);
    if (next) ipc.workspaces().then(setList).catch((e) => setErr(errMsg(e)));
  };
  const pick = (id: string) => run(async () => {
    if (id === me.workspace.id) { setOpen(false); return; }
    try { await ipc.selectWorkspace(id); const m = await ipc.refreshMe(); setOpen(false); onSwitched(m); } catch (e) { setErr(errMsg(e)); }
  });
  const items = list?.items ?? [];
  return (
    <div className="relative">
      <button type="button" className="w-full text-left" aria-haspopup="listbox" aria-expanded={open} onClick={toggle} title="Ganti workspace">{children}</button>
      {open && (
        <div role="listbox" aria-label="Workspace" className="absolute left-0 right-0 top-full z-30 mt-1 rounded-2xl border border-line bg-surface p-1.5 shadow-float">
          <ErrorBox msg={err} />
          {!list && !err && <p className="p-3 text-xs text-muted">Memuat…</p>}
          {list && items.length <= 1 && <p className="p-3 text-xs text-muted">Hanya satu workspace.</p>}
          {items.map((w) => (
            <button key={w.id} role="option" aria-selected={w.id === me.workspace.id} disabled={busy} onClick={() => pick(w.id)}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-sunken">
              <span className="min-w-0 flex-1"><span className="block truncate font-medium text-ink">{w.name}</span><span className="block text-[11px] text-muted">{ROLE[w.role] ?? w.role}</span></span>
              {w.id === me.workspace.id && <Icon name="check" className="h-4 w-4 text-primary" />}
            </button>))}
        </div>)}
    </div>
  );
}
