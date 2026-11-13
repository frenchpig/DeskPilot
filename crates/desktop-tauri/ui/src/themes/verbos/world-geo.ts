/**
 * Constructor de geometrías del Mundo Verbos: apila primitivas (cajas, cilindros, conos, esferas, extrusiones) con color
 * por vértice en una sola `BufferGeometry` sin índice, de modo que cada modelo (taberna, casco, faro, loro…) cuesta una
 * sola malla. Solo se usa al construir; nada de esto corre por fotograma.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Opciones de colocación de una pieza. */
export interface PieceOpts {
  /** Rotación Euler (x, y, z) en radianes. */
  rot?: readonly [number, number, number];
  /** Escala por eje (se aplica antes de rotar). */
  scale?: readonly [number, number, number];
  /** Multiplicador de UV (repite la textura en la pieza). */
  uv?: readonly [number, number];
}

/** Constructor de modelos con color por vértice. */
export interface GeoBuilder {
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, o?: PieceOpts): void;
  cyl(rTop: number, rBot: number, h: number, x: number, y: number, z: number, color: number, seg?: number, o?: PieceOpts): void;
  sphere(r: number, x: number, y: number, z: number, color: number, o?: PieceOpts, seg?: number): void;
  /** Añade una geometría ya hecha (se libera tras fusionarla). */
  geo(g: ThreeNs.BufferGeometry, x: number, y: number, z: number, color: number, o?: PieceOpts): void;
  /** Fusiona todo en una geometría con atributos `position`, `normal`, `uv` y `color`. */
  build(): ThreeNs.BufferGeometry;
}

/**
 * Crea un constructor vacío.
 *
 * @param THREE módulo three.
 * @returns constructor con las primitivas básicas.
 */
export function createBuilder(THREE: Three): GeoBuilder {
  const parts: { g: ThreeNs.BufferGeometry; color: ThreeNs.Color }[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  const put = (g: ThreeNs.BufferGeometry, x: number, y: number, z: number, color: number, o: PieceOpts = {}): void => {
    const [rx, ry, rz] = o.rot ?? [0, 0, 0];
    const [sx, sy, sz] = o.scale ?? [1, 1, 1];
    m.compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), s.set(sx, sy, sz));
    g.applyMatrix4(m);
    if (o.uv) {
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * o.uv[0], uv.getY(i) * o.uv[1]);
    }
    parts.push({ g, color: new THREE.Color(color) });
  };

  return {
    box: (w, h, d, x, y, z, color, o) => put(new THREE.BoxGeometry(w, h, d), x, y, z, color, o),
    cyl: (rTop, rBot, h, x, y, z, color, seg = 10, o) => put(new THREE.CylinderGeometry(rTop, rBot, h, seg), x, y, z, color, o),
    sphere: (r, x, y, z, color, o, seg = 10) => put(new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)), x, y, z, color, o),
    geo: (g, x, y, z, color, o) => put(g, x, y, z, color, o),
    build() {
      const flat = parts.map(({ g }) => (g.index ? g.toNonIndexed() : g));
      const count = flat.reduce((n, g) => n + g.getAttribute('position').count, 0);
      const pos = new Float32Array(count * 3);
      const nor = new Float32Array(count * 3);
      const uv = new Float32Array(count * 2);
      const col = new Float32Array(count * 3);
      let at = 0;
      flat.forEach((g, i) => {
        const n = g.getAttribute('position').count;
        pos.set(g.getAttribute('position').array, at * 3);
        nor.set(g.getAttribute('normal').array, at * 3);
        const u = g.getAttribute('uv');
        if (u) uv.set(u.array, at * 2);
        const c = parts[i].color;
        for (let k = 0; k < n; k += 1) col.set([c.r, c.g, c.b], (at + k) * 3);
        at += n;
      });
      for (const { g } of parts) g.dispose();
      for (const g of flat) g.dispose();
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      out.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return out;
    },
  };
}

/**
 * Contorno de casco visto desde arriba (eje X = eslora): popa recta en −X, proa en punta en +X, panza curva.
 *
 * @param len eslora.
 * @param beam manga.
 * @param bow largo del tramo de proa que se afila.
 * @param inset recorte uniforme hacia dentro (para el hueco de la borda).
 * @returns puntos (x, z) en sentido antihorario.
 */
export function hullOutline(len: number, beam: number, bow: number, inset = 0): [number, number][] {
  const hx = len / 2 - inset;
  const hz = beam / 2 - inset;
  const stern = hx - bow;
  const pts: [number, number][] = [[-hx, -hz * 0.82], [-hx + 0.12, -hz]];
  const steps = 5;
  for (let i = 1; i <= steps; i += 1) {
    const u = i / steps;
    pts.push([-hx + 0.12 + (stern + hx - 0.12) * u, -hz]);
  }
  for (let i = 1; i < 5; i += 1) {
    const u = i / 5;
    pts.push([stern + bow * u, -hz * Math.cos(u * Math.PI * 0.5) ** 0.9]);
  }
  pts.push([hx, 0]);
  for (let i = 4; i >= 1; i -= 1) {
    const u = i / 5;
    pts.push([stern + bow * u, hz * Math.cos(u * Math.PI * 0.5) ** 0.9]);
  }
  for (let i = steps; i >= 1; i -= 1) {
    const u = i / steps;
    pts.push([-hx + 0.12 + (stern + hx - 0.12) * u, hz]);
  }
  pts.push([-hx + 0.12, hz], [-hx, hz * 0.82]);
  return pts;
}

/**
 * Pieza extruida en vertical a partir de un contorno en planta (sin tapar el agujero: use un contorno y otro menor).
 *
 * @param THREE módulo three.
 * @param outer contorno exterior (x, z).
 * @param inner contorno de un hueco o `null`.
 * @param height alto de la extrusión.
 * @returns geometría con la base en y = 0.
 */
export function extrudePlan(THREE: Three, outer: readonly [number, number][], inner: readonly [number, number][] | null, height: number): ThreeNs.BufferGeometry {
  const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, z)));
  if (inner) shape.holes.push(new THREE.Path(inner.map(([x, z]) => new THREE.Vector2(x, z)).reverse()));
  const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1, curveSegments: 1 });
  g.rotateX(Math.PI / 2);
  g.translate(0, height, 0);
  return g;
}
