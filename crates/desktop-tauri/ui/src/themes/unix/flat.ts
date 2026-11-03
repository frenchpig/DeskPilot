/**
 * Vista plana de reserva del paisaje FSN: el mismo árbol (`layout.ts`) en isométrica estática y sin animación.
 * Se usa sin WebGL, con movimiento reducido o si el usuario elige «Plano». Es texto + polígonos: legible y sin GPU.
 */
import { shorten, type Layout, type Tower } from './layout.ts';

export const FLAT_W = 320;
export const FLAT_H = 250;

const BASE_SCALE = 19;
const C30 = Math.cos(Math.PI / 6);
const ORIGIN = { x: FLAT_W / 2 + 14, y: 112 };
const MARK_TEXT: Readonly<Record<string, string>> = { waiting: '?', ok: '✓', error: '×' };
/** Anchura de mundo (en torres) que sobra a los lados de las filas del árbol: fondo y raíz. */
const WORLD_MARGIN = 9.2;

type Point = readonly [number, number];
type Project = (x: number, y: number, z: number) => Point;

/**
 * Crea la proyección isométrica de un trazado, con una escala que lo hace caber en la vista.
 *
 * @param extent mitad de la anchura del trazado en unidades de mundo.
 * @returns función que lleva (x, y arriba, z hacia el observador) a coordenadas del SVG.
 */
function projector(extent: number): Project {
  const s = Math.min(BASE_SCALE, (FLAT_W * 0.94) / ((extent * 2 + WORLD_MARGIN) * C30));
  return (x, y, z) => [ORIGIN.x + (x - z) * C30 * s, ORIGIN.y + (x + z) * 0.5 * s - y * s];
}

const pt = (p: Point): string => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
const poly = (cls: string, pts: readonly Point[]): string => `<polygon class="${cls}" points="${pts.map(pt).join(' ')}"/>`;

/**
 * Escapa texto para interpolarlo en SVG.
 *
 * @param s texto libre (etiquetas de sesión y proyecto).
 * @returns el texto con `& < > " '` convertidos en entidades.
 */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** Caja alineada a los ejes: tapa y las dos caras visibles (derecha +x, izquierda +z). */
function box(iso: Project, cls: string, x: number, y0: number, z: number, w: number, d: number, h: number, capCls = ''): string {
  const [hx, hz] = [w / 2, d / 2];
  const t = [iso(x - hx, y0 + h, z - hz), iso(x + hx, y0 + h, z - hz), iso(x + hx, y0 + h, z + hz), iso(x - hx, y0 + h, z + hz)];
  const b = [iso(x + hx, y0, z - hz), iso(x + hx, y0, z + hz), iso(x - hx, y0, z + hz)];
  return `${poly(`fl-r ${cls}`, [t[1], t[2], b[1], b[0]])}${poly(`fl-l ${cls}`, [t[2], t[3], b[2], b[1]])}${poly(`fl-t ${cls} ${capCls}`, t)}`;
}

function groundGrid(iso: Project, extent: number): string {
  const lines: string[] = [];
  for (let i = -extent; i <= extent; i += 1) {
    lines.push(`M${pt(iso(i, 0, -extent))}L${pt(iso(i, 0, extent))}`, `M${pt(iso(-extent, 0, i))}L${pt(iso(extent, 0, i))}`);
  }
  return `<path class="fl-grid" d="${lines.join('')}"/>`;
}

function wires(iso: Project, layout: Layout): string {
  return layout.wires.map((w) => `<polyline class="fl-wire" points="${w.pts.map(([x, z]) => pt(iso(x, 0.02, z))).join(' ')}"/>`).join('');
}

/** Bloques de subagentes sobre la torre activa (2×2 por capa). */
function subBlocks(iso: Project, t: Tower, subs: number): string {
  let out = '';
  for (let i = 0; i < subs; i += 1) {
    const layer = Math.floor(i / 4);
    const dx = (i % 2 ? 1 : -1) * 0.24;
    const dz = (Math.floor(i / 2) % 2 ? 1 : -1) * 0.24;
    out += box(iso, 'fl-sub', t.x + dx, t.h + layer * 0.34, t.z + dz, 0.3, 0.3, 0.3);
  }
  return out;
}

function towerSvg(iso: Project, t: Tower, subs: number, mood: string): string {
  let out = box(iso, `fl-tower${t.active ? ' is-active' : ''}`, t.x, 0.1, t.z, 0.95, 0.95, t.h, `cap-${t.status}`);
  if (!t.active) return out;
  out += subBlocks(iso, { ...t, h: t.h + 0.1 }, subs);
  const mark = MARK_TEXT[mood];
  if (mark) {
    const top = iso(t.x, t.h + 0.1 + Math.ceil(subs / 4) * 0.34, t.z);
    out += `<g class="fl-mark" data-mood="${mood}" transform="translate(${pt([top[0], top[1] - 14])})"><rect x="-8" y="-9" width="16" height="16"/><text y="4" text-anchor="middle">${mark}</text></g>`;
  }
  return out;
}

/**
 * Compone el SVG interior de la vista plana.
 *
 * @param layout resultado de `buildLayout`.
 * @param mood `idle` | `running` | `waiting` | `ok` | `error`.
 * @param subs subagentes de la sesión activa (se limita a 8).
 * @returns marcado SVG sin la etiqueta `<svg>`; cada etiqueta de sesión o proyecto va escapada.
 */
export function flatMarkup(layout: Layout, mood: string, subs: number): string {
  const iso = projector(layout.extent);
  const count = Math.min(8, subs);
  const nodes: { depth: number; svg: string; label?: string }[] = [];
  const [rx, ry] = iso(layout.root.x, 0, layout.root.z + 0.7);
  nodes.push({
    depth: layout.root.x + layout.root.z,
    svg: `${box(iso, 'fl-node', layout.root.x, 0, layout.root.z, 0.9, 0.9, 0.12)}<text class="fl-label" x="${rx.toFixed(1)}" y="${(ry + 10).toFixed(1)}" text-anchor="middle">/</text>`,
  });
  for (const p of layout.projects) {
    const [lx, ly] = iso(p.x, 0, p.z - p.d / 2 - 0.1);
    nodes.push({
      depth: p.x + p.z,
      svg: `${box(iso, 'fl-slab', p.x, 0, p.z, p.w, p.d, 0.12)}<text class="fl-label fl-label--proj" x="${lx.toFixed(1)}" y="${(ly - 6).toFixed(1)}" text-anchor="middle">${esc(shorten(p.name, 18))}</text>`,
    });
  }
  for (const t of layout.towers) {
    const [lx, ly] = iso(t.x, 0, t.z + 0.75);
    const label = `<text class="fl-label${t.active ? ' fl-label--active' : ''}" x="${lx.toFixed(1)}" y="${(ly + 12).toFixed(1)}" text-anchor="middle">${esc(shorten(t.label, t.active ? 16 : 11))}</text>`;
    nodes.push({ depth: t.x + t.z, svg: box(iso, 'fl-pad', t.x, 0, t.z, 1.5, 1.5, 0.1) + towerSvg(iso, t, count, mood), label });
  }
  nodes.sort((a, b) => a.depth - b.depth);
  return [groundGrid(iso, 6), wires(iso, layout), ...nodes.map((n) => n.svg), ...nodes.flatMap((n) => (n.label ? [n.label] : []))].join('');
}
