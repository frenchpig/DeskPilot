/**
 * Capa de celdas de la piel TUI (three.js): un fragment shader sobre toda la ventana, con `pointer-events: none`, que solo
 * suma luz o tapa con el fondo (nunca altera el brillo del texto): cursor de celda con estela, rejilla de esquinas, destello de
 * diff, redibujado celda a celda de una región, glitch de error y borde de alerta. Port de `prototypes/tui-revamp/screen.js`.
 *
 * Este módulo NO importa three: recibe el módulo ya cargado (`effects.ts` lo trae con `import('three')`), así three solo
 * existe en memoria mientras la piel está activa. Un solo `requestAnimationFrame` bajo demanda: corre mientras algo se anima
 * (estela, destello, glitch, redibujado, alerta con movimiento completo) y se detiene en cuanto todo queda en reposo; con
 * movimiento «sutil» solo se pinta el estado estático (la alerta) y con «ninguno» la capa no existe.
 */
import type * as ThreeNs from 'three';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import { MOTION } from './motion.config.ts';

type Three = typeof ThreeNs;

const TRAIL = MOTION.cells.trail;
/** Intervalo mínimo entre fotogramas cuando solo respira la alerta (ms). */
const ALERT_FRAME_MS = 80;
/** Valores de reserva de los colores si el tema no los publica. */
const FALLBACK = { acc: '#00ff9c', red: '#ff5577', info: '#00d4ff', bg: '#070b09' } as const;

const FRAG = `
  precision highp float;
  uniform vec2 res, cell; uniform float time, grid, change, alert, glitch, reveal;
  uniform vec4 region; uniform vec3 trail[${TRAIL}]; uniform vec3 acc, red, info, bg;
  float h(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  float h2(vec2 c) { return h(dot(c, vec2(12.9898, 78.233))); }
  void main() {
    vec2 p = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y);
    vec2 c = floor(p / cell), f = mod(p, cell);
    vec3 add = vec3(0.0); float hide = 0.0;

    add += acc * grid * step(f.x, 1.0) * step(f.y, 1.0) * 0.08;

    for (int i = 0; i < ${TRAIL}; i++) {
      vec3 t = trail[i];
      if (t.z > 0.0 && c == t.xy) {
        float edge = step(f.x, 1.0) + step(cell.x - 1.0, f.x) + step(f.y, 1.0) + step(cell.y - 1.0, f.y);
        add += acc * t.z * (0.10 + 0.5 * min(edge, 1.0));
      }
    }

    float n = h2(c + floor(time * 22.0));
    add += acc * step(1.0 - change * 0.07, n) * change * 0.30;

    vec2 edgeD = min(p, res - p) / cell;
    float edge = min(edgeD.x, edgeD.y);
    float breath = 0.5 + 0.5 * sin(time * 1.6);
    add += red * alert * step(h2(c + 7.0 + floor(time * 4.0)), 0.55 - edge * 0.16) * (0.10 + 0.10 * breath) * step(edge, 3.0);

    float row = floor(p.y / cell.y);
    float bar = step(0.92 - glitch * 0.25, h(row + floor(time * 18.0) * 3.7)) * glitch;
    add += red * bar * step(0.55, h2(vec2(floor(c.x / 4.0), row))) * 0.32;
    add += info * bar * step(h2(vec2(floor(c.x / 4.0), row)), 0.3) * 0.22;

    if (reveal < 1.5) {
      bool inside = p.x >= region.x && p.x <= region.z && p.y >= region.y && p.y <= region.w;
      float order = h2(c) * 0.55 + (p.y / res.y) * 0.45;
      float front = reveal * 1.15 - order;
      if (inside && front < 0.0) hide = 1.0;
      if (inside && front >= 0.0 && front < 0.07) add += acc * 0.35;
    }
    gl_FragColor = vec4(add * (1.0 - hide) + bg * hide, hide);
  }`;

/** Una celda de la estela: columna y fila de la celda y su brillo restante (0 = apagada). */
export interface TrailCell {
  x: number;
  y: number;
  z: number;
}

/**
 * Celda de la rejilla que contiene un punto.
 *
 * @param x posición horizontal en px.
 * @param y posición vertical en px.
 * @param cell tamaño de la celda en px.
 * @returns columna y fila.
 */
export function cellOf(x: number, y: number, cell: { x: number; y: number }): [number, number] {
  return [Math.floor(x / cell.x), Math.floor(y / cell.y)];
}

/**
 * Enciende una celda al frente de la estela (la más antigua sale).
 *
 * @param trail estela, mutada en sitio.
 * @param cx columna.
 * @param cy fila.
 */
export function pushTrail(trail: TrailCell[], cx: number, cy: number): void {
  const oldest = trail.pop();
  if (!oldest) return;
  oldest.x = cx;
  oldest.y = cy;
  oldest.z = 1;
  trail.unshift(oldest);
}

/**
 * Apaga la estela con el paso del tiempo.
 *
 * @param trail estela, mutada en sitio.
 * @param dt segundos transcurridos.
 * @returns `true` si queda alguna celda encendida.
 */
export function decayTrail(trail: TrailCell[], dt: number): boolean {
  let lit = false;
  for (const t of trail) {
    if (t.z <= 0) continue;
    t.z = Math.max(0, t.z - dt * MOTION.cells.fade);
    lit ||= t.z > 0;
  }
  return lit;
}

/**
 * Color CSS en hexadecimal (`#rgb` o `#rrggbb`) a componentes 0–1 (sin conversión de espacio de color: el shader escribe tal cual).
 *
 * @param css valor de la variable CSS.
 * @param fallback hexadecimal de reserva si el valor no se reconoce.
 * @returns rojo, verde y azul.
 */
export function parseHex(css: string, fallback: string): [number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css.trim()) ?? /^#([0-9a-f]{6})$/i.exec(fallback);
  const raw = m ? m[1] : '000000';
  const hex = raw.length === 3 ? [...raw].map((c) => c + c).join('') : raw;
  const n = parseInt(hex, 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Tramo de una animación de uniform: llega a `to` en `ms`. */
export interface Segment {
  to: number;
  ms: number;
}

/** Animación en marcha de un uniform: tramos consecutivos. */
export interface Tween {
  from: number;
  segs: readonly Segment[];
  i: number;
  start: number;
  quad: boolean;
}

/**
 * Valor de una animación en un instante; avanza de tramo cuando el actual termina.
 *
 * @param tw animación (muta `i`, `from` y `start` al cambiar de tramo).
 * @param now instante en ms.
 * @returns valor actual y si terminó.
 */
export function sampleTween(tw: Tween, now: number): { value: number; done: boolean } {
  for (;;) {
    const seg = tw.segs[tw.i];
    const k = seg.ms <= 0 ? 1 : Math.min(1, (now - tw.start) / seg.ms);
    if (k < 1) return { value: tw.from + (seg.to - tw.from) * (tw.quad ? k * k : k), done: false };
    if (tw.i === tw.segs.length - 1) return { value: seg.to, done: true };
    tw.from = seg.to;
    tw.start += seg.ms;
    tw.i += 1;
  }
}

/** Capa de celdas en marcha. */
export interface Cells {
  /** Destello de diff: unas celdas se encienden y se apagan, como cuando ratatui repinta solo lo que cambió. */
  pulse(ms?: number): void;
  /** Redibuja una región celda a celda en orden pseudoaleatorio (toda la ventana o solo el centro). */
  wipe(area: 'screen' | 'center', ms: number): void;
  /** Franjas de glitch que se apagan en tres tiempos. */
  glitch(): void;
  /** Borde de alerta: celdas rojas que parpadean mientras dura. */
  alert(on: boolean): void;
  /** Libera animaciones, renderer, geometría, material, contexto WebGL y el canvas. */
  dispose(): void;
}

/** Entorno de la capa: movimiento, foco y pérdida del contexto WebGL. */
export interface CellsEnv {
  motion(): MotionLevel;
  active(): boolean;
  onLost(): void;
}

/** Mide la celda del texto monoespaciado (ancho de «M» y alto de línea). */
function measureCell(): [number, number] {
  const cs = getComputedStyle(document.body);
  const g = document.createElement('canvas').getContext('2d');
  const size = parseFloat(cs.fontSize) || 13;
  if (!g) return [8.4, Math.round(size * 1.45)];
  g.font = `${cs.fontSize} ${cs.fontFamily}`;
  return [Math.max(6, g.measureText('M').width), Math.round(size * 1.45)];
}

/**
 * Crea la capa de celdas y la deja en el documento.
 *
 * @param THREE módulo de three ya cargado.
 * @param env movimiento, foco y aviso de contexto perdido.
 * @returns la capa, o `null` si no hay WebGL.
 */
export function createCells(THREE: Three, env: CellsEnv): Cells | null {
  const canvas = document.createElement('canvas');
  canvas.className = 'fx-tui-cells';
  canvas.setAttribute('aria-hidden', 'true');
  let renderer: ThreeNs.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  document.body.append(canvas);

  const css = getComputedStyle(document.documentElement);
  const color = (name: string, fallback: string): ThreeNs.Vector3 => new THREE.Vector3(...parseHex(css.getPropertyValue(name), fallback));
  const trail: TrailCell[] = Array.from({ length: TRAIL }, () => ({ x: -1, y: -1, z: 0 }));
  const trailVecs = trail.map(() => new THREE.Vector3(-1, -1, 0));
  const u = {
    res: { value: new THREE.Vector2(1, 1) },
    cell: { value: new THREE.Vector2(...measureCell()) },
    time: { value: 0 },
    grid: { value: 0 },
    change: { value: 0 },
    alert: { value: 0 },
    glitch: { value: 0 },
    reveal: { value: 2 },
    region: { value: new THREE.Vector4(0, 0, 1e5, 1e5) },
    trail: { value: trailVecs },
    acc: { value: color('--accent', FALLBACK.acc) },
    red: { value: color('--danger', FALLBACK.red) },
    info: { value: color('--info', FALLBACK.info) },
    bg: { value: color('--bg', FALLBACK.bg) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: u,
    blending: THREE.NoBlending,
    depthTest: false,
    transparent: false,
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: FRAG,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  scene.add(new THREE.Mesh(geometry, material));

  const tweens = new Map<'change' | 'glitch' | 'alert' | 'reveal', Tween>();
  let disposed = false;
  let raf = 0;
  let prev = 0;
  let lastDraw = 0;
  let t0 = 0;
  let lastCell = '';
  const full = (): boolean => env.motion() === 'full' && env.active();

  /** Ajusta el canvas a la ventana (a 1x: son celdas de texto, no hace falta nitidez de píxel). */
  function resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    u.res.value.set(w, h);
    u.cell.value.set(...measureCell());
    kick();
  }

  function render(): void {
    for (let i = 0; i < TRAIL; i++) trailVecs[i].set(trail[i].x, trail[i].y, trail[i].z);
    u.grid.value = full() ? 1 : 0;
    renderer.render(scene, camera);
  }

  /** Anima un uniform por tramos; sin movimiento completo salta directamente al valor final. */
  function tween(key: 'change' | 'glitch' | 'alert' | 'reveal', from: number, segs: readonly Segment[], quad = false): void {
    if (!full()) {
      u[key].value = segs[segs.length - 1].to;
      kick();
      return;
    }
    u[key].value = from;
    tweens.set(key, { from, segs, i: 0, start: performance.now(), quad });
    kick();
  }

  /** Avanza las animaciones y la estela; `true` si algo sigue vivo. */
  function advance(now: number, dt: number): boolean {
    for (const [key, tw] of tweens) {
      const { value, done } = sampleTween(tw, now);
      u[key].value = value;
      if (done) tweens.delete(key);
    }
    const lit = decayTrail(trail, dt);
    return tweens.size > 0 || lit;
  }

  function frame(now: number): void {
    raf = 0;
    if (disposed || document.hidden) return;
    const busy = advance(now, Math.min(0.1, (now - prev) / 1000));
    prev = now;
    const breathing = full() && u.alert.value > 0.01;
    if (busy || now - lastDraw >= ALERT_FRAME_MS) {
      u.time.value = full() ? (now - t0) / 1000 : 0;
      render();
      lastDraw = now;
    }
    if (busy || breathing) raf = requestAnimationFrame(frame);
  }

  function kick(): void {
    if (disposed || raf || document.hidden) return;
    prev = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /** Cursor de celda: la celda bajo el puntero se enciende y deja una estela que se apaga. */
  const onPointer = (e: PointerEvent): void => {
    if (!full()) return;
    const [cx, cy] = cellOf(e.clientX, e.clientY, u.cell.value);
    const key = `${cx},${cy}`;
    if (key === lastCell) return;
    lastCell = key;
    pushTrail(trail, cx, cy);
    kick();
  };
  const onLost = (e: Event): void => {
    e.preventDefault();
    env.onLost();
  };
  const onVisible = (): void => {
    if (!document.hidden) kick();
  };

  t0 = performance.now();
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisible);
  canvas.addEventListener('webglcontextlost', onLost);
  void document.fonts?.ready.then(() => {
    if (!disposed) resize();
  });
  resize();

  return {
    pulse(ms = MOTION.cells.pulse) {
      tween('change', 1, [{ to: 0, ms }], true);
    },
    wipe(area, ms) {
      if (!full()) return;
      const center = area === 'center' ? document.querySelector('[data-region="center"]') : null;
      const r = center?.getBoundingClientRect();
      if (r) u.region.value.set(r.left, r.top, r.right, r.bottom);
      else u.region.value.set(0, 0, 1e5, 1e5);
      tween('reveal', 0, [{ to: 1, ms }, { to: 2, ms: 0 }]);
      render();
    },
    glitch() {
      tween('glitch', 1, MOTION.cells.glitch.map((s) => ({ to: s.to, ms: s.ms })));
    },
    alert(on) {
      tween('alert', u.alert.value, [{ to: on ? 1 : 0, ms: MOTION.cells.alert }]);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      tweens.clear();
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisible);
      canvas.removeEventListener('webglcontextlost', onLost);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
