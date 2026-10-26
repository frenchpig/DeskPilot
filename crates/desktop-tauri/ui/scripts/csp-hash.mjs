// Calcula el hash CSP (sha256, base64) del script inline anti-destello de un index.html.
// Uso: node scripts/csp-hash.mjs [ruta/a/index.html]   (por defecto, el de origen)
// Sale con código 1 si el script no existe.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = resolve(process.argv[2] ?? `${root}/index.html`);
const match = /<script data-anti-flash>([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'));
if (!match) {
  console.error(`No hay script data-anti-flash en ${file}`);
  process.exit(1);
}
console.log(`'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
