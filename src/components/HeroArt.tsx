/** Hills & trees illustration (decorative, static) — verbatim from the website. Colors come from the --art-* tokens, so it follows light/dark. */
const f = (n: string) => ({ fill: `rgb(var(--${n}))` });
const Tree = ({ x, y, s = 1, c = 'art-5' }: { x: number; y: number; s?: number; c?: string }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M0-62 22-24H8L28 8H-28L-8-24H-22Z" style={f(c)} /><rect x="-3" y="8" width="6" height="22" rx="1" style={f(c)} />
  </g>
);
export default function HeroArt({ className = '', variant = 'wide' }: { className?: string; variant?: 'wide' | 'card' }) {
  return (
    <svg aria-hidden viewBox="0 0 800 260" preserveAspectRatio="xMidYMax slice" className={className}>
      <circle cx={variant === 'wide' ? 430 : 560} cy="120" r="70" style={f('art-sun')} opacity=".7" />
      <path d="M0 190c120-40 260-50 420-30s260 10 380-20v120H0Z" style={f('art-2')} />
      <path d="M0 215c160-40 330-30 480-5s240 0 320-12v62H0Z" style={f('art-3')} />
      <path d="M0 238c200-30 360-20 520-4s200 0 280-8v34H0Z" style={f('art-4')} />
      {variant === 'wide' ? <>
        <Tree x={70} y={170} s={1.35} /><Tree x={125} y={190} s={1} c="art-6" /><Tree x={560} y={205} s={.9} /><Tree x={610} y={195} s={1.1} c="art-6" /><Tree x={770} y={200} s={1.2} />
      </> : <>
        <Tree x={90} y={215} s={.9} c="art-6" /><Tree x={640} y={190} s={1.5} /><Tree x={705} y={205} s={1.05} c="art-6" /><Tree x={775} y={180} s={1.7} />
      </>}
    </svg>
  );
}
