/*
 * Vista plana de reserva del paisaje FSN: el mismo árbol (geom.js) en isométrica estática y sin animación.
 * Se usa sin WebGL, con movimiento reducido o si el usuario elige «Plano». Es texto + polígonos: legible y barata.
 */

export const FLAT_W = 320;
export const FLAT_H = 250;

const S = 19;
const C30 = Math.cos(Math.PI / 6);
const ORIGIN = { x: FLAT_W / 2 + 14, y: 112 };
const MARK_TEXT = { waiting: '?', ok: '✓', error: '×' };

/** Proyecta un punto de mundo (x, y arriba, z hacia el observador) a la isométrica plana. */
function iso(x, y, z) {
  return [ORIGIN.x + (x - z) * C30 * S, ORIGIN.y + (x + z) * 0.5 * S - y * S];
}

const pt = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
const poly = (cls, pts) => `<polygon class="${cls}" points="${pts.map(pt).join(' ')}"/>`;

/** Escapa texto para interpolarlo en SVG. */
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Acorta una etiqueta a `n` caracteres con puntos suspensivos. */
export function shorten(label, n) {
  return label.length > n ? `${label.slice(0, n - 1)}…` : label;
}

/** Caja alineada a los ejes: tapa y las dos caras visibles (derecha +x, izquierda +z). */
function box(cls, x, y0, z, w, d, h, capCls = '') {
  const [hx, hz] = [w / 2, d / 2];
  const t = [iso(x - hx, y0 + h, z - hz), iso(x + hx, y0 + h, z - hz), iso(x + hx, y0 + h, z + hz), iso(x - hx, y0 + h, z + hz)];
  const b = [iso(x + hx, y0, z - hz), iso(x + hx, y0, z + hz), iso(x - hx, y0, z + hz)];
  return `${poly(`fl-r ${cls}`, [t[1], t[2], b[1], b[0]])}${poly(`fl-l ${cls}`, [t[2], t[3], b[2], b[1]])}${poly(`fl-t ${cls} ${capCls}`, t)}`;
}

function groundGrid(extent) {
  const lines = [];
  for (let i = -extent; i <= extent; i += 1) {
    lines.push(`M${pt(iso(i, 0, -extent))}L${pt(iso(i, 0, extent))}`, `M${pt(iso(-extent, 0, i))}L${pt(iso(extent, 0, i))}`);
  }
  return `<path class="fl-grid" d="${lines.join('')}"/>`;
}

function wires(layout) {
  return layout.wires.map((w) => `<polyline class="fl-wire" points="${w.pts.map(([x, z]) => pt(iso(x, 0.02, z))).join(' ')}"/>`).join('');
}

/** Bloques de subagentes sobre la torre activa (2×2 por capa). */
function subBlocks(t, subs) {
  let out = '';
  for (let i = 0; i < subs; i += 1) {
    const layer = Math.floor(i / 4);
    const dx = (i % 2 ? 1 : -1) * 0.24;
    const dz = (Math.floor(i / 2) % 2 ? 1 : -1) * 0.24;
    out += box('fl-sub', t.x + dx, t.h + layer * 0.34, t.z + dz, 0.3, 0.3, 0.3);
  }
  return out;
}

function towerSvg(t, subs, mood) {
  const cap = `cap-${t.status}`;
  let out = box(`fl-tower${t.active ? ' is-active' : ''}`, t.x, 0.1, t.z, 0.95, 0.95, t.h, cap);
  if (t.active) out += subBlocks({ ...t, h: t.h + 0.1 }, subs);
  const top = iso(t.x, t.h + 0.1 + (t.active ? Math.ceil(subs / 4) * 0.34 : 0), t.z);
  if (t.active && MARK_TEXT[mood]) {
    out += `<g class="fl-mark" data-mood="${mood}" transform="translate(${pt([top[0], top[1] - 14])})"><rect x="-8" y="-9" width="16" height="16"/><text y="4" text-anchor="middle">${MARK_TEXT[mood]}</text></g>`;
  }
  return out;
}

/**
 * Compone el SVG interior de la vista plana.
 * @param {object} layout Resultado de `buildLayout`.
 * @param {string} mood `idle` | `running` | `waiting` | `ok` | `error`.
 * @param {number} subs Subagentes de la sesión activa (0–8).
 * @returns {string} Marcado SVG (sin la etiqueta `<svg>`).
 */
export function flatMarkup(layout, mood, subs) {
  const parts = [groundGrid(6), wires(layout)];
  const nodes = [
    { depth: layout.root.x + layout.root.z, svg: box('fl-node', layout.root.x, 0, layout.root.z, 0.9, 0.9, 0.12) + `<text class="fl-label" x="${iso(layout.root.x, 0, layout.root.z + 0.7)[0].toFixed(1)}" y="${(iso(layout.root.x, 0, layout.root.z + 0.7)[1] + 10).toFixed(1)}" text-anchor="middle">/</text>` },
  ];
  layout.projects.forEach((p) => {
    const [lx, ly] = iso(p.x, 0, p.z - p.d / 2 - 0.1);
    nodes.push({ depth: p.x + p.z, svg: box('fl-slab', p.x, 0, p.z, p.w, p.d, 0.12) + `<text class="fl-label fl-label--proj" x="${lx.toFixed(1)}" y="${(ly - 6).toFixed(1)}" text-anchor="middle">${esc(shorten(p.name, 18))}</text>` });
  });
  layout.towers.forEach((t) => {
    const [lx, ly] = iso(t.x, 0, t.z + 0.75);
    const label = `<text class="fl-label${t.active ? ' fl-label--active' : ''}" x="${lx.toFixed(1)}" y="${(ly + 12).toFixed(1)}" text-anchor="middle">${esc(shorten(t.label, t.active ? 16 : 11))}</text>`;
    nodes.push({ depth: t.x + t.z, svg: box('fl-pad', t.x, 0, t.z, 1.5, 1.5, 0.1) + towerSvg(t, subs, mood), label });
  });
  nodes.sort((a, b) => a.depth - b.depth);
  parts.push(...nodes.map((n) => n.svg));
  parts.push(...nodes.filter((n) => n.label).map((n) => n.label));
  return parts.join('');
}
