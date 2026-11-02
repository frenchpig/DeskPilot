/*
 * Mascota «cubo»: el contrato la anima por CSS (`html[data-mood]`), pero un cubo que gira de verdad necesita
 * recalcular sus caras. Este módulo solo reescribe la geometría (`points` y `matrix` de mascot.svg) con el
 * mismo cubo isométrico en las ranuras md/sm/xs; el color, los gestos y las marcas siguen siendo CSS.
 */
import { cubeGeometry, pointsAttr } from './geom.js';

const VIEW = { cx: 50, cy: 58, s: 22 };
const BASE_THETA = 0.5;
const ORBIT = 1.65;
const BLOCK_H = 0.32;
const PLUG_H = 0.4;
const PLUG_REST_Y = 1 + PLUG_H;
const PLUG_LIFT = 2.4;
const REST_Y = [-0.3, 0.2, 0.7];
const TAU = Math.PI * 2;

/** Cómo se mueve el giro en cada mood: `spin` rad/s continuo, o balanceo/bloqueo hacia un ángulo objetivo. */
const MODES = {
  idle: { spin: 0.3 },
  running: { spin: 0.62 },
  waiting: { base: BASE_THETA, sway: 0.55, rate: 0.8 },
  ok: { base: BASE_THETA },
  error: { base: BASE_THETA },
};

/** Diferencia angular más corta de `a` a `b` en (-π, π]. */
function wrap(a, b) {
  return ((((b - a) % TAU) + TAU + Math.PI) % TAU) - Math.PI;
}

/** Localiza los polígonos de un grupo `[data-cube]` una sola vez. */
function bindCube(g) {
  const faces = [0, 1, 2, 3].map((k) => {
    const el = g.querySelector(`:scope > [data-f="${k}"]`);
    return { el, base: el.querySelector('.fc'), shade: el.querySelector('.sh'), art: el.querySelector('[data-art]') };
  });
  const top = g.querySelector(':scope > [data-f="t"]');
  return { g, faces, ta: top.querySelector('.ta'), tb: top.querySelector('.tb') };
}

/** Escribe en el SVG la geometría de un cubo ya calculada. */
function paintCube(cube, geo) {
  geo.faces.forEach((f, i) => {
    const t = cube.faces[i];
    if (!f.visible) { t.el.setAttribute('display', 'none'); return; }
    t.el.removeAttribute('display');
    const pts = pointsAttr(f.pts);
    t.base.setAttribute('points', pts);
    t.shade.setAttribute('points', pts);
    t.shade.setAttribute('fill-opacity', f.dark.toFixed(2));
    if (t.art) t.art.setAttribute('transform', `matrix(${f.matrix.map((n) => n.toFixed(2)).join(' ')})`);
  });
  cube.ta.setAttribute('points', pointsAttr(geo.top.tris[0]));
  cube.tb.setAttribute('points', pointsAttr(geo.top.tris[1]));
}

/**
 * Crea el conductor de todas las mascotas `.mascot` de la página.
 * @returns {{update(dt:number, t:number, mood:string, opts:{reduced:boolean}):void, mount():void}}
 *   `update` avanza el giro y repinta; `mount` enlaza las mascotas nuevas (las ranuras xs se recrean al cambiar el mood).
 */
export function createMascotDriver() {
  const bound = new Map();
  let theta = BASE_THETA;
  let plugLift = PLUG_LIFT;

  /** Enlaza mascotas nuevas y olvida las que ya no están en el documento. */
  function mount() {
    const live = new Set(document.querySelectorAll('svg.mascot'));
    for (const svg of live) {
      if (bound.has(svg) || !svg.querySelector('[data-part="body"]')) continue;
      const figure = svg.querySelector('[data-part="figure"]');
      bound.set(svg, {
        figure,
        body: bindCube(svg.querySelector('[data-part="body"]')),
        blocks: [...svg.querySelectorAll('[data-part="blk"]')].map(bindCube),
        plug: bindCube(svg.querySelector('[data-part="plug"]')),
      });
    }
    for (const svg of bound.keys()) if (!svg.isConnected) bound.delete(svg);
  }

  /** Avanza el ángulo según el modo del mood actual. */
  function advance(dt, t, mood, reduced) {
    const mode = MODES[mood] ?? MODES.idle;
    if (reduced) { theta = BASE_THETA; return; }
    if (mode.spin !== undefined) { theta = (theta + mode.spin * dt) % TAU; return; }
    const target = mode.base + (mode.sway ? mode.sway * Math.sin(t * mode.rate) : 0);
    theta += wrap(theta, target) * (1 - Math.exp(-dt * 4));
  }

  /** Cubos que orbitan: suben y bajan solo en `running` con movimiento. */
  function blockCenter(i, t, bob) {
    const a = (i * TAU) / 3;
    const y = bob ? -0.1 + 0.8 * Math.sin(t * 2.6 + i * 2.1) : REST_Y[i];
    return [ORBIT * Math.cos(a), y, ORBIT * Math.sin(a)];
  }

  function update(dt, t, mood, { reduced }) {
    advance(dt, t, mood, reduced);
    if (mood === 'ok') plugLift = reduced ? 0 : plugLift * Math.exp(-dt * 5);
    else plugLift = PLUG_LIFT;
    const bob = mood === 'running' && !reduced;
    const hide = mood === 'error';
    for (const m of bound.values()) {
      if (hide) continue;
      paintCube(m.body, cubeGeometry(theta, VIEW));
      if (mood === 'running') {
        const geos = m.blocks.map((b, i) => cubeGeometry(theta, VIEW, blockCenter(i, t, bob), BLOCK_H));
        m.blocks.forEach((b, i) => paintCube(b, geos[i]));
        sortByDepth(m, geos);
      }
      if (mood === 'ok') paintCube(m.plug, cubeGeometry(theta, VIEW, [0, PLUG_REST_Y + plugLift, 0], PLUG_H));
    }
  }

  /** Mantiene el orden de pintado según la profundidad (los cubos lejanos van detrás del cuerpo). */
  function sortByDepth(m, geos) {
    const items = [{ cube: m.body, depth: 0 }, ...m.blocks.map((b, i) => ({ cube: b, depth: geos[i].depth }))];
    items.sort((a, b) => a.depth - b.depth);
    const parent = m.body.g.parentNode;
    const plug = m.plug.g;
    items.forEach((it, idx) => {
      if (parent.children[idx] !== it.cube.g) parent.insertBefore(it.cube.g, plug);
    });
  }

  return { update, mount };
}
