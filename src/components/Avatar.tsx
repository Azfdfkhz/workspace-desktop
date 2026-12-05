import { initials } from '../lib/format';

const UKURAN = { sm: 'h-7 w-7 text-[10px]', md: 'h-9 w-9 text-xs', lg: 'h-11 w-11 text-sm' } as const;

/** Lingkaran inisial (RM, DM, …). Warna mengikuti token tema, jadi ikut berubah di mode gelap. */
export default function Avatar({ name, size = 'md', className = '' }: { name?: string | null; size?: keyof typeof UKURAN; className?: string }) {
  return (
    <span aria-hidden title={name ?? undefined}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-info-soft font-bold text-info ${UKURAN[size]} ${className}`}>
      {initials(name)}
    </span>
  );
}