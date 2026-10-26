/**
 * frame-probe: mide el coste de cuadro de la UI con streaming simulado y scroll.
 *
 * Uso (desde la raíz del repo, con `pnpm -C crates/desktop-tauri/ui build` hecho):
 *   node scripts/desktop/frame-probe.ts [--skins=crt,tui,glass,aero] [--motion=full|subtle|none]
 *                                       [--seconds=8] [--budget=16.7] [--idle=10] [--best-of=1] [--json=ruta]
 *
 * Fases por piel:
 *   streaming  respuesta simulada a 20 Hz anclada al fondo.
 *   scroll     el usuario sube y baja con la rueda mientras el streaming sigue.
 *   reposo     sin streaming; no debe haber Long Animation Frames > 50 ms.
 *
 * Dos métricas por cuadro:
 *   coste  tiempo de hilo principal del cuadro (rAF + estilo + layout + pintado), medido desde
 *          el callback de rAF hasta la tarea siguiente. No depende del vsync ni del reloj de la
 *          pantalla, así que es la métrica que decide el resultado.
 *   rAF    intervalo entre cuadros. Mezcla coste con la carga de la máquina; se informa y solo
 *          decide si la máquina estaba tranquila (carga 1 min < núcleos).
 *
 * Código de salida 1 si algún p95 de coste supera el presupuesto, hay Long Animation Frames en
 * reposo, o (máquina tranquila) el p95 de rAF supera el presupuesto más `JITTER_MS`.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from '../../crates/desktop-tauri/ui/node_modules/@playwright/test/index.mjs';
import { chromiumPath } from '../../crates/desktop-tauri/ui/e2e/browser.ts';

const UI_DIR = resolve(import.meta.dirname, '../../crates/desktop-tauri/ui');
const PORT = Number(process.env.PROBE_PORT ?? 4180);
const JITTER_MS = 0.5;
const DROPPED_MS = 25;
const WARMUP_MS = 1500;

interface Phase { raf: number[]; cost: number[]; loaf: number }
interface Row {
  skin: string; phase: string; frames: number;
  costP50: number; costP95: number; costMax: number;
  rafP50: number; rafP95: number; dropped: number; loaf: number; pass: boolean;
}

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }),
);
const skins = (args.skins ?? 'crt,tui,glass,aero').split(',');
const seconds = Number(args.seconds ?? 8);
const idleSeconds = Number(args.idle ?? 10);
const bestOf = Math.max(1, Number(args['best-of'] ?? 1));
const budget = Number(args.budget ?? 16.7);
const motion = args.motion ?? 'full';
const quiet = loadavg()[0] < cpus().length;

/** Percentil (vecino más cercano) de una lista cualquiera. */
function pct(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function row(skin: string, phase: string, data: Phase): Row {
  const costP95 = pct(data.cost, 95);
  const rafP95 = pct(data.raf, 95);
  const costOk = costP95 <= budget;
  const rafOk = !quiet || rafP95 <= budget + JITTER_MS;
  const loafOk = phase !== 'reposo' || data.loaf === 0;
  return {
    skin, phase, frames: data.cost.length,
    costP50: pct(data.cost, 50), costP95, costMax: Math.max(0, ...data.cost),
    rafP50: pct(data.raf, 50), rafP95, dropped: data.raf.filter((d) => d > DROPPED_MS).length,
    loaf: data.loaf, pass: costOk && rafOk && loafOk,
  };
}

async function startPreview(): Promise<ChildProcess> {
  const child = spawn('pnpm', ['exec', 'vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: UI_DIR, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${PORT}/`)).ok) return child;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  child.kill();
  throw new Error('vite preview no arrancó; ejecuta antes `pnpm -C crates/desktop-tauri/ui build`');
}

/** Instala en la página el medidor de cuadros; la fase activa se cambia con `window.__phase`. */
function installMeter(): void {
  const w = window as unknown as { __phase: string; __log: Record<string, Phase> };
  w.__phase = 'streaming';
  w.__log = {};
  const slot = () => (w.__log[w.__phase] ??= { raf: [], cost: [], loaf: 0 });
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.duration > 50) slot().loaf++;
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch {
    // Chromium sin Long Animation Frames: solo se informan costes e intervalos.
  }
  const channel = new MessageChannel();
  let start = 0;
  let last = performance.now();
  channel.port1.onmessage = () => slot().cost.push(performance.now() - start);
  const tick = (now: number) => {
    slot().raf.push(now - last);
    last = now;
    start = performance.now();
    channel.port2.postMessage(0);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

type Browser = Awaited<ReturnType<typeof chromium.launch>>;

/** Abre la piel, espera a que esté estable e instala el medidor. */
async function openMeasured(browser: Browser, skin: string, stream: 'live' | 'off') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`http://localhost:${PORT}/?skin=${skin}&motion=${motion}&stream=${stream}`);
  await page.waitForSelector('html[data-ready="true"]');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(WARMUP_MS);
  await page.evaluate(installMeter);
  return page;
}

const readLog = () => (window as unknown as { __log: Record<string, Phase> }).__log;
const EMPTY: Phase = { raf: [], cost: [], loaf: 0 };

/** Streaming anclado y luego scroll del usuario con el streaming activo. */
async function measureLive(browser: Browser, skin: string): Promise<Row[]> {
  const page = await openMeasured(browser, skin, 'live');
  await page.waitForTimeout((seconds * 1000) / 2);
  await page.evaluate(() => { (window as unknown as { __phase: string }).__phase = 'scroll'; });
  await page.locator('.vlist').hover();
  const end = Date.now() + (seconds * 1000) / 2;
  let dir = -1;
  let step = 0;
  while (Date.now() < end) {
    await page.mouse.wheel(0, dir * 240);
    await page.waitForTimeout(40);
    if (++step % 12 === 0) dir = -dir;
  }
  const log = await page.evaluate(readLog);
  await page.close();
  return ['streaming', 'scroll'].map((name) => row(skin, name, log[name] ?? EMPTY));
}

/** Sin streaming: no debe haber Long Animation Frames > 50 ms. */
async function measureIdle(browser: Browser, skin: string): Promise<Row[]> {
  const page = await openMeasured(browser, skin, 'off');
  await page.evaluate(() => { (window as unknown as { __phase: string }).__phase = 'reposo'; });
  await page.waitForTimeout(idleSeconds * 1000);
  const log = await page.evaluate(readLog);
  await page.close();
  return [row(skin, 'reposo', log.reposo ?? EMPTY)];
}

/** Con varias corridas, conserva por fase la de menor p95 de coste (descarta ruido de otras cargas). */
function bestRows(runs: Row[][]): Row[] {
  return runs[0].map((_, i) => runs.map((run) => run[i]).reduce((best, r) => (r.costP95 < best.costP95 ? r : best)));
}

async function main(): Promise<number> {
  const server = await startPreview();
  const browser: Browser = await chromium.launch({ executablePath: chromiumPath() });
  const rows: Row[] = [];
  try {
    for (const skin of skins) {
      const runs: Row[][] = [];
      for (let i = 0; i < bestOf; i++) runs.push([...(await measureLive(browser, skin)), ...(await measureIdle(browser, skin))]);
      rows.push(...bestRows(runs));
    }
  } finally {
    await browser.close();
    server.kill();
  }

  const f = (n: number) => n.toFixed(1).padStart(6);
  console.log(`frame-probe  movimiento=${motion}  presupuesto=${budget} ms  carga(1 min)=${loadavg()[0].toFixed(1)} en ${cpus().length} núcleos  máquina ${quiet ? 'tranquila' : 'CARGADA: rAF solo informativo'}`);
  console.log('piel   fase       cuadros  coste p50  p95  max   rAF p50  p95  perdidos  LoAF  estado');
  for (const r of rows) {
    console.log(`${r.skin.padEnd(6)} ${r.phase.padEnd(10)} ${String(r.frames).padStart(6)}  ${f(r.costP50)} ${f(r.costP95)} ${f(r.costMax)}  ${f(r.rafP50)} ${f(r.rafP95)} ${String(r.dropped).padStart(8)} ${String(r.loaf).padStart(5)}  ${r.pass ? 'OK' : 'FALLA'}`);
  }
  if (args.json) writeFileSync(args.json, JSON.stringify(rows, null, 2));
  return rows.every((r) => r.pass) ? 0 : 1;
}

process.exit(await main());
