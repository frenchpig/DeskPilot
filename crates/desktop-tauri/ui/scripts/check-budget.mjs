// Presupuestos iniciales (gzip), tal como los referencia dist/index.html:
//  - JS: script de entrada y sus modulepreload.
//  - CSS: hojas `<link rel="stylesheet">` (tokens de todas las pieles + estilos de la app).
// Los chunks de efectos (three.js, canvas, `skin.css` por piel) se cargan bajo demanda y no cuentan.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

// 1024 KB (1 MB, decisión del usuario 2026-11-26; antes 102): con el revamp integrado el JS inicial mide ~108 KB gzip.
// El peso en disco de una piel no cuenta: su CSS, tipografías y detalle son chunks lazy y en
// memoria solo vive la piel activa (ver `themes/index.ts`).
const JS_BUDGET_KB = Number(process.env.JS_BUDGET_KB ?? 1024);
const CSS_BUDGET_KB = Number(process.env.CSS_BUDGET_KB ?? 40);
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');

/** Suma (gzip) de los archivos referenciados, listando cada uno. */
function gzipTotalKb(refs) {
  let total = 0;
  for (const ref of new Set(refs)) {
    const bytes = gzipSync(readFileSync(join(dist, ref.replace(/^\//, '')))).length;
    total += bytes;
    console.log(`${ref.padEnd(40)} ${(bytes / 1024).toFixed(1)} KB gzip`);
  }
  return total / 1024;
}

const jsRefs = [...html.matchAll(/<(?:script[^>]*src|link[^>]*rel="modulepreload"[^>]*href)="([^"]+\.js)"/g)].map((m) => m[1]);
const cssRefs = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+\.css)"/g)].map((m) => m[1]);
if (jsRefs.length === 0) {
  console.error('dist/index.html no referencia ningún JS; ejecuta `pnpm build` antes.');
  process.exit(2);
}

const jsKb = gzipTotalKb(jsRefs);
const cssKb = gzipTotalKb(cssRefs);
console.log(`JS inicial: ${jsKb.toFixed(1)} KB gzip (presupuesto ${JS_BUDGET_KB} KB)`);
console.log(`CSS inicial: ${cssKb.toFixed(1)} KB gzip (presupuesto ${CSS_BUDGET_KB} KB)`);
process.exit(jsKb <= JS_BUDGET_KB && cssKb <= CSS_BUDGET_KB ? 0 : 1);
