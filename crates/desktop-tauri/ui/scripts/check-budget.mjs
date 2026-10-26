// Presupuesto de JS inicial: suma (gzip) del script de entrada y sus modulepreload, tal como los
// referencia dist/index.html. Los chunks de efectos se cargan bajo demanda y no cuentan.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = Number(process.env.JS_BUDGET_KB ?? 100);
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');

const refs = [...html.matchAll(/<(?:script[^>]*src|link[^>]*rel="modulepreload"[^>]*href)="([^"]+\.js)"/g)].map((m) => m[1]);
if (refs.length === 0) {
  console.error('dist/index.html no referencia ningún JS; ejecuta `pnpm build` antes.');
  process.exit(2);
}

let total = 0;
for (const ref of new Set(refs)) {
  const bytes = gzipSync(readFileSync(join(dist, ref.replace(/^\//, '')))).length;
  total += bytes;
  console.log(`${ref.padEnd(40)} ${(bytes / 1024).toFixed(1)} KB gzip`);
}
const kb = total / 1024;
console.log(`JS inicial: ${kb.toFixed(1)} KB gzip (presupuesto ${BUDGET_KB} KB)`);
process.exit(kb <= BUDGET_KB ? 0 : 1);
