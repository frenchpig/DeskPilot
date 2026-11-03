/**
 * Vista plana de reserva del paisaje FSN: el mismo árbol (`layout.ts`) en isométrica estática y sin animación.
 * Se usa sin WebGL, con movimiento reducido o si el usuario elige «Plano». Es texto + polígonos: legible y sin GPU.
 */
import { shortTitle } from '../../features/chat/swarm-summary.ts';
import { shorten, type Layout, type Tower } from './layout.ts';
import { AGENT_COLS, AGENT_PITCH, AGENT_Z0, MORE_SLOT, plazaRows, slotOffset, type AgentState, type Assignment } from './swarm.ts';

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

/** Altura de un bloque de subagente en el plano: en pie si está vivo o necesita atención, hundido si terminó. */
const AGENT_FLAT_H: Readonly<Record<AgentState, number>> = { working: 0.6, waiting: 0.6, failed: 0.6, done: 0.1, stopped: 0.1 };
const PLAZA_Y = 0.06;

/**
 * Plaza y bloques de los subagentes delante de la torre activa, de atrás hacia delante. Cada bloque lleva su estado
 * (`data-state`, que colorea y hace parpadear `effects.css`) y un `<title>` con su nombre para el puntero y los lectores.
 */
function swarmSvg(iso: Project, t: Tower, swarm: Assignment): string {
  const rows = plazaRows(swarm);
  if (rows === 0) return '';
  const cz = t.z + AGENT_Z0 + ((rows - 1) * AGENT_PITCH.z) / 2;
  let out = box(iso, 'fl-pad fl-plaza', t.x, 0, cz, AGENT_COLS * AGENT_PITCH.x + 0.2, rows * AGENT_PITCH.z + 0.2, PLAZA_Y);
  const items: { depth: number; svg: string }[] = [];
  swarm.slots.forEach((dot, i) => {
    if (!dot) return;
    const { dx, dz } = slotOffset(i);
    const name = `${dot.kind || 'agente'} · ${shorten(shortTitle(dot.label).text, 40)}`;
    items.push({ depth: dx + dz, svg: `<g class="fl-agent" data-state="${dot.state}"><title>${esc(name)}</title>${box(iso, 'fl-sub', t.x + dx, PLAZA_Y, t.z + dz, 0.36, 0.36, AGENT_FLAT_H[dot.state])}</g>` });
  });
  if (swarm.overflow > 0) {
    const { dx, dz } = slotOffset(MORE_SLOT);
    const [lx, ly] = iso(t.x + dx, PLAZA_Y + 0.5, t.z + dz);
    const text = `+${swarm.overflow}`;
    items.push({
      depth: dx + dz,
      svg: `<g class="fl-agent" data-state="more"><title>${esc(`${text} subagentes más`)}</title>${box(iso, 'fl-sub', t.x + dx, PLAZA_Y, t.z + dz, 0.62, 0.62, 0.45)}<text class="fl-label" x="${lx.toFixed(1)}" y="${(ly - 3).toFixed(1)}" text-anchor="middle">${text}</text></g>`,
    });
  }
  items.sort((a, b) => a.depth - b.depth);
  for (const it of items) out += it.svg;
  return out;
}

function towerSvg(iso: Project, t: Tower, mood: string): string {
  let out = box(iso, `fl-tower${t.active ? ' is-active' : ''}`, t.x, 0.1, t.z, 0.95, 0.95, t.h, `cap-${t.status}`);
  if (!t.active) return out;
  const mark = MARK_TEXT[mood];
  if (mark) {
    const top = iso(t.x, t.h + 0.2, t.z);
    out += `<g class="fl-mark" data-mood="${mood}" transform="translate(${pt([top[0], top[1] - 14])})"><rect x="-8" y="-9" width="16" height="16"/><text y="4" text-anchor="middle">${mark}</text></g>`;
  }
  return out;
}

/**
 * Compone el SVG interior de la vista plana.
 *
 * @param layout resultado de `buildLayout`.
 * @param mood `idle` | `running` | `waiting` | `ok` | `error`.
 * @param swarm reparto de los subagentes de la sesión activa en casillas (`assignSlots`).
 * @returns marcado SVG sin la etiqueta `<svg>`; cada etiqueta de sesión, proyecto o subagente va escapada.
 */
export function flatMarkup(layout: Layout, mood: string, swarm: Assignment): string {
  const iso = projector(layout.extent);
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
    nodes.push({ depth: t.x + t.z, svg: box(iso, 'fl-pad', t.x, 0, t.z, 1.5, 1.5, 0.1) + towerSvg(iso, t, mood), label });
    if (t.active) nodes.push({ depth: t.x + t.z + AGENT_Z0 + 0.7, svg: swarmSvg(iso, t, swarm) });
  }
  nodes.sort((a, b) => a.depth - b.depth);
  return [groundGrid(iso, 6), wires(iso, layout), ...nodes.map((n) => n.svg), ...nodes.flatMap((n) => (n.label ? [n.label] : []))].join('');
}
