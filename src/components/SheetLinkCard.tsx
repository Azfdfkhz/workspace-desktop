import { useEffect, useRef, useState } from 'react';
import { api, type SheetLink, type SheetList, type SheetPreview } from '../island/model';
import { errMsg } from '../lib/ipc';
import { Field } from '../ui';

/**
 * "Simpan ke Spreadsheet" for the task form (same behaviour as the web SheetSyncCard and the island card).
 * Uses only documented endpoints: GET sheets, GET sheets/preview. The link is sent as `sheet` on POST tasks.
 * `onChange(link, problem)`: `link` is set when the card is on and the sheet is ready; `problem` is a message
 * when the card is on but the choice cannot be saved yet (the parent must block submit).
 */
export function SheetLinkCard({ onChange, disabled }: { onChange: (link: SheetLink | null, problem: string | null) => void; disabled?: boolean }) {
  const [list, setList] = useState<SheetList | null>(null);
  const [listErr, setListErr] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [doc, setDoc] = useState(''); const [tab, setTab] = useState(''); const [table, setTable] = useState('');
  const [prev, setPrev] = useState<SheetPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const cb = useRef(onChange); cb.current = onChange;

  useEffect(() => {
    let alive = true;
    api.sheets().then((r) => { if (alive) { setList(r); setDoc(r.items[0]?.id ?? ''); } })
      .catch((e) => { if (alive) { setList({ drive_connected: false, items: [] }); setListErr(errMsg(e)); } });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!on || !doc) { setPrev(null); setBusy(false); return; }
    const my = ++seq.current; setBusy(true);
    api.sheetPreview(doc, tab || undefined, table || undefined)
      .then((p) => { if (my !== seq.current) return; setPrev(p); if (p.ok) { if (!tab) setTab(p.tab); if (p.tables.length && !table) setTable(p.table); } })
      .catch((e) => { if (my === seq.current) setPrev({ ok: false, error: errMsg(e) }); })
      .finally(() => { if (my === seq.current) setBusy(false); });
  }, [on, doc, tab, table]);

  useEffect(() => {
    if (!on) return cb.current(null, null);
    if (busy) return cb.current(null, 'Spreadsheet masih diperiksa. Tunggu sebentar.');
    if (!prev || !prev.ok || !prev.ready || !doc || !tab) return cb.current(null, 'Perbaiki pilihan Spreadsheet, atau matikan tombolnya untuk menyimpan tanpa Spreadsheet.');
    cb.current({ doc_id: doc, tab, table: table || undefined }, null);
  }, [on, busy, prev, doc, tab, table]);

  const usable = !!list?.drive_connected && (list?.items.length ?? 0) > 0;
  const p = prev;
  return (
    <div className="rounded-xl border border-line p-3">
      <label className="flex items-start justify-between gap-3">
        <span><b className="block text-sm">Simpan ke Spreadsheet</b>
          <span className="text-xs text-muted">Tugas jadi satu baris di Google Sheets: deskripsi, PIC, deadline, status, dan link file ikut tercantum.</span></span>
        <input type="checkbox" aria-label="Simpan juga ke Spreadsheet" checked={on && usable} disabled={!usable || disabled}
          onChange={(e) => { setOn(e.target.checked); setTab(''); setTable(''); setPrev(null); }} />
      </label>
      {!list && <p className="mt-2 text-xs text-muted">Memuat daftar Spreadsheet…</p>}
      {list && !list.drive_connected && <p className="mt-2 text-xs text-muted">Google Drive belum terhubung. Minta Leader menghubungkannya di Settings web.{listErr ? ` (${listErr})` : ''}</p>}
      {list?.drive_connected && !list.items.length && <p className="mt-2 text-xs text-muted">Belum ada Google Sheets di daftar Dokumen. Tambahkan dulu di web, lalu kembali ke sini.</p>}
      {on && usable && (
        <div className="mt-3 space-y-3">
          <Field label="Spreadsheet" id="sh-doc"><select id="sh-doc" className="input" value={doc} onChange={(e) => { setDoc(e.target.value); setTab(''); setTable(''); setPrev(null); }}>
            {list!.items.map((d) => <option key={d.id} value={d.id}>{d.title} · {d.doc_type}</option>)}</select></Field>
          <Field label="Tab" id="sh-tab"><select id="sh-tab" className="input" value={tab} disabled={!p || !p.ok} onChange={(e) => { setTab(e.target.value); setTable(''); }}>
            {p && p.ok ? p.tabs.map((t) => <option key={t} value={t}>{t}</option>) : <option value="">{busy ? 'Memuat…' : '—'}</option>}</select></Field>
          {p && p.ok && p.tables.length > 1 && <Field label="Tabel di tab ini" id="sh-table"><select id="sh-table" className="input" value={table} onChange={(e) => setTable(e.target.value)}>
            {p.tables.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>}
          <p role="status" aria-live="polite" className={`text-xs ${p && (!p.ok || !p.ready) && !busy ? 'text-warn' : 'text-muted'}`}>
            {busy ? 'Memeriksa kolom di sheet…'
              : p && !p.ok ? `⚠ ${p.error}`
              : p && p.ok && !p.ready ? `⚠ ${p.note}`
              : p && p.ok ? `Kolom terdeteksi: ${p.recognized.join(', ')}. ${p.note}` : ''}
          </p>
        </div>
      )}
    </div>
  );
}
