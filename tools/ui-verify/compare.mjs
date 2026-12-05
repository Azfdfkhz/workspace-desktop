// Usage: node compare.mjs <baseline.json> <new.json>  — exits 1 if any flow's IPC trace differs or any flow failed.
import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
let same = 0, diff = 0, failed = 0;
for (const k of Object.keys(a)) {
  const x = a[k], y = b[k];
  if (!y || !y.ok) { failed++; console.log(`✗ FAILED  ${k}: ${y?.failure}`); continue; }
  const eq = JSON.stringify(x.calls) === JSON.stringify(y.calls);
  if (eq) { same++; continue; }
  diff++; console.log(`≠ TRACE DIFFERS  ${k}`);
  const max = Math.max(x.calls.length, y.calls.length);
  for (let i = 0; i < max; i++) if (x.calls[i] !== y.calls[i]) console.log(`    #${i}\n      before: ${x.calls[i]}\n      after:  ${y.calls[i]}`);
}
console.log(`\n${Object.keys(a).length} flows: ${same} identical IPC traces, ${diff} differ, ${failed} failed`);
process.exit(diff || failed ? 1 : 0);
