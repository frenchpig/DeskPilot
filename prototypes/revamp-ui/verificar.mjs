/**
 * Verificación headless de una piel del revamp contra el contrato.
 *
 * Sirve la raíz del repo por HTTP (las importmaps usan `/prototypes/…` y `/crates/…`), abre `<carpeta>/index.html` y comprueba:
 * errores de consola, IDs `data-fn` frente al inventario (recorriendo estados,
 * vistas y diálogos) y clic en cada `[data-act]` visible de cada vista y estado.
 *
 * Uso: node prototypes/revamp-ui/verificar.mjs <carpeta> [--port 8790] [--shots]
 *   <carpeta>  p. ej. `revamp-ui`, `unix-revamp`, `crt-revamp`.
 *   --shots    guarda capturas estándar en `<carpeta>/capturas/`.
 * Requiere Playwright global (`/usr/lib/node_modules/playwright`).
 * `faltanEnDom` lista IDs que el recorrido automático no alcanza (interacciones de
 * más de un clic); `faltanEnFuente` los que no existen ni en el contrato ni en el HTML.
 * Sale con código 1 si hay errores de consola o `faltanEnFuente` no está vacío.
 */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/usr/lib/node_modules/');
const { chromium } = require('playwright');

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REPO = dirname(ROOT);
const INVENTARIO = join(REPO, 'reviews', 'inventario-funcional-ui.md');
const STATES = ['trabajando', 'permiso', 'plan', 'pregunta', 'vacio', 'error', 'terminada', 'desconectado'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary' };
const CLICK_TIMEOUT_MS = 400;

/**
 * Lee los argumentos de la línea de órdenes.
 * @returns {{ folder: string, port: number, shots: boolean }}
 * @throws {Error} si falta la carpeta.
 */
function parseArgs() {
  const a = process.argv.slice(2);
  const folder = a.find((x) => !x.startsWith('--') && a[a.indexOf(x) - 1] !== '--port');
  if (!folder) throw new Error('Falta la carpeta de la piel (p. ej. crt-revamp)');
  const pi = a.indexOf('--port');
  return { folder, port: pi >= 0 ? Number(a[pi + 1]) : 8790, shots: a.includes('--shots') };
}

/**
 * Levanta un servidor estático de solo lectura sobre `prototypes/`.
 * @param {number} port Puerto local.
 * @returns {Promise<import('node:http').Server>}
 */
function serve(port) {
  const srv = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(REPO, path.endsWith('/') ? path + 'index.html' : path);
    if (!file.startsWith(REPO)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok(srv)));
}

/** Ejecuta un paso del contrato en la página y deja que se pinte. */
async function step(page, fn, arg) {
  await page.evaluate(fn, arg);
  await page.waitForTimeout(120);
}

/** IDs `data-fn` presentes ahora en el DOM. */
const idsNow = (page) => page.evaluate(() => [...document.querySelectorAll('[data-fn]')].flatMap((e) => e.dataset.fn.split(/\s+/)));

/**
 * Recorre estados, vistas y diálogos acumulando IDs.
 * @returns {Promise<Set<string>>}
 */
async function collectIds(page) {
  const seen = new Set(await idsNow(page));
  const add = async () => (await idsNow(page)).forEach((x) => seen.add(x));
  for (const st of STATES) { await step(page, (s) => { Contrato.go('chat'); Contrato.setSt(s); }, st); await add(); }
  await step(page, () => Contrato.setSt('trabajando'));
  for (const v of await page.evaluate(() => Object.keys(Contrato.views))) { await step(page, (x) => Contrato.go(x), v); await add(); }
  await step(page, () => Contrato.go('chat'));
  for (const d of await page.evaluate(() => Object.keys(Contrato.dialogs))) {
    await step(page, (x) => { try { Contrato.openDialog(x); } catch (e) { console.error('openDialog ' + x + ': ' + e.message); } }, d);
    await add();
    await step(page, () => document.querySelectorAll('dialog[open]').forEach((x) => x.close()));
  }
  return seen;
}

/**
 * Hace clic en cada `[data-act]` visible de una vista/estado cuyo par acción+argumento
 * no se haya probado aún, restaurando el contexto tras cada clic.
 * @param {Set<string>} done Pares `act|arg` ya probados (se amplía).
 * @returns {Promise<{ clicks: number, fallos: string[] }>}
 */
async function clickAll(page, view, st, done, seen) {
  const reset = async () => (await page.keyboard.press('Escape'), page.evaluate(([v, s]) => {
    document.querySelectorAll('dialog[open]').forEach((x) => x.close());
    Contrato.go(v); if (s) Contrato.setSt(s);
  }, [view, st]));
  await reset();
  await page.waitForTimeout(60);
  const keys = await page.evaluate(() => [...document.querySelectorAll('[data-act]')].map((e, i) => {
    const r = e.getBoundingClientRect();
    return { i, k: e.dataset.act + '|' + (e.dataset.arg ?? ''), vis: r.width > 0 && r.height > 0 && !e.disabled && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) };
  }));
  let clicks = 0; const fallos = [];
  for (const { i, k, vis } of keys) {
    if (!vis || done.has(k) || k.startsWith('app.quit-now')) continue;
    const found = await page.evaluate((key) => {
      const el = [...document.querySelectorAll('[data-act]')].find((e) => e.dataset.act + '|' + (e.dataset.arg ?? '') === key && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      if (el) el.setAttribute('data-verif', '');
      return Boolean(el);
    }, k);
    if (!found) continue;
    done.add(k);
    const loc = page.locator('[data-verif]').first();
    await loc.click({ timeout: CLICK_TIMEOUT_MS }).then(async () => { clicks++; (await idsNow(page)).forEach((x) => seen.add(x)); }).catch((e) => fallos.push(`${view}/${st || '-'} ${k} · ${(e.message.match(/<[^>]+> (?:from .+ )?(?:subtree )?intercepts pointer events|element is not (?:visible|stable|enabled)|outside of the viewport/) || [e.message.split('\n').map((x) => x.trim()).filter(Boolean).pop()])[0]}`));
    await page.evaluate(() => document.querySelectorAll('[data-verif]').forEach((e) => e.removeAttribute('data-verif')));
    await reset();
  }
  return { clicks, fallos };
}

/** Capturas estándar de la fase 3. */
async function shots(page, folder) {
  const dir = join(ROOT, folder, 'capturas');
  await mkdir(dir, { recursive: true });
  const snap = async (name, fn, arg) => { await step(page, fn, arg); await page.waitForTimeout(500); await page.screenshot({ path: join(dir, name + '.png') }); };
  const closeAll = () => document.querySelectorAll('dialog[open]').forEach((x) => x.close());
  await snap('01-chat-trabajando', () => { Contrato.go('chat'); Contrato.setSt('trabajando'); });
  await snap('02-permiso', () => Contrato.setSt('permiso'));
  await snap('03-plan', () => Contrato.setSt('plan'));
  await snap('04-mision-detalle', () => { Contrato.setSt('trabajando'); Contrato.go('mis'); const b = document.querySelector('[data-view="mis"] [data-act="mission.open"]'); if (b) b.click(); });
  await snap('05-ajustes', () => Contrato.go('ajustes'));
  await snap('06-uso', () => Contrato.go('uso'));
  await snap('07-biblioteca', () => Contrato.go('bib'));
  await snap('08-dialogo', () => { Contrato.go('chat'); Contrato.openDialog('launcher'); });
  await snap('09-paleta', () => { document.querySelectorAll('dialog[open]').forEach((x) => x.close()); Contrato.openDialog('palette'); });
  await step(page, closeAll);
  await page.setViewportSize({ width: 1000, height: 800 });
  await snap('10-1000px', () => { Contrato.go('chat'); Contrato.setSt('trabajando'); });
}

async function main() {
  const { folder, port, shots: wantShots } = parseArgs();
  const inv = new Set((await readFile(INVENTARIO, 'utf8')).match(/\b[A-Z]{2}-[0-9]{2}\b/g));
  const srv = await serve(port);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`); });
  try {
    await page.goto(`http://127.0.0.1:${port}/prototypes/${folder}/index.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.Contrato, null, { timeout: 8000 });
    await page.waitForTimeout(800);
    const seen = await collectIds(page);
    let clicks = 0; const fallos = []; const done = new Set();
    const views = await page.evaluate(() => Object.keys(Contrato.views));
    const runs = [...STATES.map((s) => ['chat', s]), ...views.filter((v) => v !== 'chat').map((v) => [v, null])];
    for (const [v, s] of runs) {
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => window.Contrato, null, { timeout: 8000 });
      const r = await clickAll(page, v, s, done, seen); clicks += r.clicks; fallos.push(...r.fallos);
    }
    const missing = [...inv].filter((x) => !seen.has(x)).sort();
    const src = (await readFile(join(ROOT, 'revamp-ui', 'contrato.js'), 'utf8')) + (await readFile(join(ROOT, folder, 'index.html'), 'utf8'));
    const missingSrc = missing.filter((x) => !src.includes(x));
    if (wantShots) await shots(page, folder);
    const uniq = [...new Set(errors)];
    console.log(JSON.stringify({ folder, inventario: inv.size, vistos: [...seen].filter((x) => inv.has(x)).length, faltanEnDom: missing, faltanEnFuente: missingSrc, clics: clicks, noClicables: fallos.slice(0, 30), totalNoClicables: fallos.length, errores: uniq.slice(0, 30), totalErrores: uniq.length }, null, 2));
    process.exitCode = uniq.length || missingSrc.length ? 1 : 0;
  } finally {
    await browser.close();
    srv.close();
  }
}

main().catch((e) => { console.error(e); process.exit(2); });
