// Usage: node token-parity.mjs <path-to-website>/src/app/globals.css [desktop tokens.css]
// Fails (exit 1) if any website color token differs from the Desktop copy, or is missing. Guards design drift.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const [webPath, deskPath = join(here, '../../src/design/tokens.css')] = process.argv.slice(2);
if (!webPath) { console.error('usage: token-parity.mjs <website globals.css> [desktop tokens.css]'); process.exit(2); }
const grab = (css, sel) => {
  // anchor on a real rule start (beginning of a line), so selector text inside comments is never matched
  const m0 = new RegExp('^' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{', 'm').exec(css); if (!m0) return null;
  const j = m0.index + m0[0].length - 1; let d = 0;
  for (let k = j; k < css.length; k++) { if (css[k] === '{') d++; else if (css[k] === '}' && --d === 0) { const map = {}; for (const m of css.slice(j + 1, k).matchAll(/--([\w-]+):\s*([^;]+);/g)) map[m[1]] = m[2].trim(); return map; } }
};
const web = readFileSync(webPath, 'utf8'), desk = readFileSync(deskPath, 'utf8');
let bad = 0, n = 0;
for (const sel of [':root', ":root[data-theme='dark']"]) {
  const w = grab(web, sel), d = grab(desk, sel);
  for (const [k, v] of Object.entries(w)) { n++; if (d?.[k] !== v) { bad++; console.log(`✗ ${sel} --${k}: website "${v}" vs desktop "${d?.[k] ?? 'MISSING'}"`); } }
}
console.log(bad ? `\n${bad} of ${n} tokens differ` : `✓ all ${n} website tokens (light + dark) are identical in the Desktop`);
process.exit(bad ? 1 : 0);
