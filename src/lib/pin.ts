// Application PIN rules. Mirrors security.rs (Rust is authoritative; this only gives instant feedback).
export const PIN_MIN = 4;
export const PIN_MAX = 8;

export const digitsOnly = (v: string) => v.replace(/\D/g, '').slice(0, PIN_MAX);

export function pinError(p: string): string | null {
  if (!/^\d+$/.test(p) || p.length < PIN_MIN || p.length > PIN_MAX) return `PIN harus ${PIN_MIN}–${PIN_MAX} angka.`;
  const d = [...p].map(Number);
  const run = (ok: (a: number, b: number) => boolean) => d.every((x, i) => i === 0 || ok(d[i - 1], x));
  if (run((a, b) => a === b) || run((a, b) => b - a === 1) || run((a, b) => a - b === 1)) return 'PIN terlalu mudah ditebak (angka berulang atau berurutan).';
  return null;
}
