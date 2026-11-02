/*
 * Geometría compartida del tema «unix»: proyección de cubos (mascota) y trazado del árbol de archivos (FSN).
 * Módulo puro, sin DOM: lo usan la mascota, el paisaje WebGL y el plano isométrico de reserva.
 */

const ELEV = Math.PI / 6;
const COS_E = Math.cos(ELEV);
const SIN_E = Math.sin(ELEV);

/** Separación entre torres y posiciones de las tres filas del árbol (unidades de mundo). */
export const SPACING = 1.9;
export const ROW_Z = { root: -3.8, project: 0, session: 3.4 };
const PROJECT_GAP = 1.1;

/** Altura de torre por estado de sesión (SessionStatus). */
export const TOWER_H = { busy: 1.5, waiting: 1.2, idle: 0.9, ended: 1.0, interrupted: 0.8, starting: 0.9 };

/**
 * Proyecta un punto 3D tras girar el objeto `theta` radianes sobre el eje vertical.
 * @param {number[]} p [x, y, z] en el sistema del objeto (y hacia arriba, z hacia el observador).
 * @param {number} theta Giro en radianes.
 * @param {{cx:number, cy:number, s:number}} view Centro y escala en píxeles.
 * @returns {{x:number, y:number, z:number}} Punto en pantalla y profundidad (z>0 = más cerca).
 */
export function projectPoint(p, theta, view) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const xr = p[0] * c + p[2] * s;
  const zr = -p[0] * s + p[2] * c;
  return { x: view.cx + view.s * xr, y: view.cy + view.s * (-p[1] * COS_E + zr * SIN_E), z: zr };
}

const FACES = [
  { n: [0, 0, 1], t: [1, 0, 0] },
  { n: [1, 0, 0], t: [0, 0, -1] },
  { n: [0, 0, -1], t: [-1, 0, 0] },
  { n: [-1, 0, 0], t: [0, 0, 1] },
];
const CORNERS = [[-1, 1], [1, 1], [1, -1], [-1, -1]];

/** Redondea a una décima para mantener cortos los atributos SVG. */
const r1 = (n) => Math.round(n * 10) / 10;

/** Convierte puntos {x,y} en el valor del atributo `points` de un polígono SVG. */
export function pointsAttr(pts) {
  return pts.map((q) => `${r1(q.x)},${r1(q.y)}`).join(' ');
}

/**
 * Calcula las cinco caras visibles de un cubo girado, listas para pintar en SVG.
 * @param {number} theta Giro sobre el eje vertical.
 * @param {{cx:number, cy:number, s:number}} view Encuadre en píxeles.
 * @param {number[]} [center] Centro del cubo en el sistema del objeto (gira con él).
 * @param {number} [h] Medio lado.
 * @returns {{faces:Array, top:{pts:object[], tris:object[][]}, depth:number}}
 *   Cada cara: `visible`, `pts` (4 esquinas), `matrix` (u,v ∈ [-1,1] → pantalla, v hacia arriba) y `dark` (0–0.5).
 */
export function cubeGeometry(theta, view, center = [0, 0, 0], h = 1) {
  const P = (q) => projectPoint([center[0] + h * q[0], center[1] + h * q[1], center[2] + h * q[2]], theta, view);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const faces = FACES.map((f, k) => {
    const nxr = f.n[0] * cos + f.n[2] * sin;
    const nzr = -f.n[0] * sin + f.n[2] * cos;
    const o = P(f.n);
    const du = P([f.n[0] + f.t[0], f.n[1] + f.t[1], f.n[2] + f.t[2]]);
    const dv = P([f.n[0], f.n[1] + 1, f.n[2]]);
    const pts = CORNERS.map(([u, v]) => P([f.n[0] + u * f.t[0], v, f.n[2] + u * f.t[2]]));
    const dark = Math.min(0.5, Math.max(0, 0.32 - 0.45 * (-0.5 * nxr + 0.5 * nzr)));
    return { k, visible: nzr > 0.002, pts, dark, matrix: [du.x - o.x, du.y - o.y, dv.x - o.x, dv.y - o.y, o.x, o.y] };
  });
  const tp = [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]].map(P);
  return { faces, top: { pts: tp, tris: [[tp[0], tp[1], tp[2]], [tp[0], tp[2], tp[3]]] }, depth: P([0, 0, 0]).z };
}

/**
 * Normaliza las sesiones y calcula el árbol: raíz → proyectos → sesiones, con cables en el suelo.
 * @param {{id:string, label:string, project:string, status:string, active?:boolean, subs?:number}[]} sessions
 * @returns {{root:object, projects:object[], towers:object[], wires:object[], activePath:number[][], extent:number}}
 */
export function buildLayout(sessions) {
  const names = [...new Set(sessions.map((s) => s.project))];
  const widths = names.map((n) => sessions.filter((s) => s.project === n).length * SPACING);
  const total = widths.reduce((a, b) => a + b, 0) + PROJECT_GAP * Math.max(0, names.length - 1);
  let cursor = -total / 2;
  const projects = [];
  const towers = [];
  const wires = [];
  names.forEach((name, i) => {
    const px = cursor + widths[i] / 2;
    cursor += widths[i] + PROJECT_GAP;
    projects.push({ name, x: px, z: ROW_Z.project, w: widths[i] - 0.3, d: 1.5 });
    const own = sessions.filter((s) => s.project === name);
    const down = [[0, ROW_Z.root + 0.5], [0, -1.9], [px, -1.9], [px, ROW_Z.project - 0.75]];
    wires.push({ pts: down, owner: -1 });
    own.forEach((s, j) => {
      const x = px + (j - (own.length - 1) / 2) * SPACING;
      const pts = [[px, ROW_Z.project + 0.75], [px, 1.7], [x, 1.7], [x, ROW_Z.session - 0.85]];
      towers.push({ ...s, x, z: ROW_Z.session, h: (TOWER_H[s.status] ?? 0.9) + (s.active ? 0.35 : 0), path: [...down, ...pts] });
      wires.push({ pts, owner: towers.length - 1 });
    });
  });
  const active = towers.find((t) => t.active) ?? towers[0];
  return {
    root: { x: 0, z: ROW_Z.root },
    projects,
    towers,
    wires,
    activePath: active ? active.path : [],
    extent: total / 2,
  };
}
