import { STEPS, stepIndex } from '../lib/format';

/** Penunjuk tahap: To do → Dikerjakan → Direview → Selesai. Revisi tetap di "Dikerjakan"; dibatalkan = tak ada tahap aktif. */
export default function TaskStepper({ status }: { status: string }) {
  const idx = stepIndex(status);
  const lebar = idx <= 0 ? 0 : (idx / (STEPS.length - 1)) * 75;   // garis berjalan dari pusat titik pertama (12,5%) ke terakhir (87,5%)
  return (
    <ol className="relative grid grid-cols-4" aria-label="Tahap tugas">
      <span aria-hidden className="absolute left-[12.5%] right-[12.5%] top-[7px] h-0.5 rounded-full bg-line" />
      <span aria-hidden className="absolute left-[12.5%] top-[7px] h-0.5 rounded-full bg-primary-deep" style={{ width: `${lebar}%` }} />
      {STEPS.map((nama, i) => {
        const selesai = idx >= 0 && i < idx, aktif = i === idx;
        return (
          <li key={nama} aria-current={aktif ? 'step' : undefined} className="relative flex flex-col items-center gap-2.5 text-center">
            <span aria-hidden className={`relative z-10 h-3.5 w-3.5 rounded-full ${aktif ? 'bg-primary-deep ring-4 ring-primary-soft' : selesai ? 'bg-primary-deep' : 'bg-line-strong'}`} />
            <span className={`text-xs ${aktif ? 'font-semibold text-ink' : selesai ? 'text-muted' : 'text-faint'}`}>{nama}</span>
          </li>
        );
      })}
    </ol>
  );
}
