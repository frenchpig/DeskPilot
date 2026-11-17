/**
 * Aire y agua del Ship it Aero: cintas «swoosh» de viento (las curvas de luz de los fondos Frutiger Aero), halo de
 * escaneo, destellos de lente, burbujas del estanque, arco iris con sus nubecitas, nube de lluvia con chaparrón, charco
 * con ondas y salpicadura del koi. Cada pieza expone un `update` sin asignaciones por fotograma.
 */
import type * as ThreeNs from 'three';
import {
  AQUA,
  AQUA_LIGHT,
  DECK_Y,
  POND_R,
  POND_Y,
  PUFF_R,
  RAINBOW,
  STORM,
  WATER,
  WHITE,
  flareStar,
  glossy,
  put,
  seeded,
  smooth,
  type Own,
  type Three,
} from './rocket-kit.ts';

const RIBBON_SAMPLES = 64;
/** Halo de las cintas de viento: celeste saturado para leerse sobre el cielo claro. */
const SWOOSH = 0x3fb6ee;
const BUBBLES = 18;
const STARS = 10;
const DROPS = 56;

/** Recorrido de cada cinta: entra baja por la izquierda, roza la cabezuela y sube al cielo por la derecha. */
const RIBBON_PATHS: readonly (readonly [number, number, number])[][] = [
  [[-2.6, 0.55, -0.9], [-1.3, 0.95, -0.45], [-0.25, 1.4, 0.32], [0.9, 2.0, 0.42], [2.2, 3.1, 0.1], [3.6, 4.6, -0.3]],
  [[-2.6, 0.3, 0.5], [-1.1, 0.5, 0.62], [0.15, 0.95, 0.6], [1.3, 1.6, 0.3], [2.7, 2.7, 0.0], [3.9, 3.7, -0.2]],
  [[-2.4, 1.7, -0.55], [-1.1, 1.85, -0.35], [0.2, 2.05, -0.15], [1.4, 2.7, 0.0], [2.8, 3.9, 0.2], [3.8, 5.0, 0.3]],
];

export interface Wind {
  /** @param strength 0 = calma; 1 = brisa; >1 = ráfaga. */
  update(t: number, strength: number): void;
}

/**
 * Cinta de luz a lo largo de una curva, con ancho que se retuerce y alfa por vértice.
 *
 * @returns malla y atributo de color RGBA para animar el alfa.
 */
function ribbon(THREE: Three, own: Own, curve: ThreeNs.Curve<ThreeNs.Vector3>, width: number, color: number, twist: number): { mesh: ThreeNs.Mesh; colors: ThreeNs.BufferAttribute } {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color(color);
  const p = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();
  const z = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= RIBBON_SAMPLES; i += 1) {
    const u = i / RIBBON_SAMPLES;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, tan);
    side.crossVectors(tan, z).normalize();
    const tw = u * 2.6 + twist;
    side.multiplyScalar(Math.cos(tw)).addScaledVector(z, Math.sin(tw)).normalize();
    const w = width * (0.35 + 0.65 * Math.sin(u * Math.PI));
    pos.push(p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
    col.push(c.r, c.g, c.b, 0, c.r, c.g, c.b, 0);
    if (i < RIBBON_SAMPLES) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = own(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const colors = new THREE.Float32BufferAttribute(col, 4);
  geo.setAttribute('color', colors);
  geo.setIndex(idx);
  const mat = own(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, colors };
}

/**
 * Tres cintas de viento, cada una con halo aguamarina y alma blanca: una ráfaga de luz las recorre de izquierda a
 * derecha y su brillo crece con la fuerza del viento.
 *
 * @param THREE módulo three.
 * @param own registra recursos para liberarlos.
 * @param root raíz de la escena.
 * @returns control del viento.
 */
export function createWind(THREE: Three, own: Own, root: ThreeNs.Object3D): Wind {
  const strips = RIBBON_PATHS.flatMap((path, j) => {
    const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const halo = ribbon(THREE, own, curve, 0.09, SWOOSH, j * 1.3);
    const core = ribbon(THREE, own, curve, 0.028, WHITE, j * 1.3);
    root.add(halo.mesh, core.mesh);
    return [
      { ...halo, j, gain: 0.8 },
      { ...core, j, gain: 1 },
    ];
  });
  return {
    update(t, strength) {
      for (const s of strips) {
        s.mesh.visible = strength > 0.02;
        if (!s.mesh.visible) continue;
        const head = ((t * (0.32 + strength * 0.22) + s.j * 0.37) % 1) * 1.6 - 0.2;
        const tail = 0.55;
        for (let i = 0; i <= RIBBON_SAMPLES; i += 1) {
          const u = i / RIBBON_SAMPLES;
          const d = head - u;
          const gust = d >= 0 && d < tail ? (1 - d / tail) ** 1.4 * smooth(0, 0.04, d + 0.04) : 0;
          const ends = smooth(0, 0.12, u) * smooth(1, 0.82, u);
          const a = Math.min(1, (gust * 0.9 + 0.1) * Math.min(1, strength) * ends * s.gain);
          s.colors.setW(i * 2, a);
          s.colors.setW(i * 2 + 1, a);
        }
        s.colors.needsUpdate = true;
      }
    },
  };
}

export interface Halo {
  /** @param scan altura de la franja (−1 a 1) o `null` para ocultar. */
  update(at: ThreeNs.Vector3, scan: number | null): void;
}

/**
 * Halo de cristal azul que recorre el vilano al verificar.
 *
 * @returns control del halo.
 */
export function createHalo(THREE: Three, own: Own, root: ThreeNs.Object3D): Halo {
  const mat = glossy(THREE, own)(AQUA, 0.8, 240);
  mat.emissive.set(0x0a5a8a);
  const ring = new THREE.Mesh(own(new THREE.TorusGeometry(1, 0.035, 10, 48)), mat);
  ring.visible = false;
  root.add(ring);
  return {
    update(at, scan) {
      ring.visible = scan !== null;
      if (scan === null) return;
      const r = Math.sqrt(Math.max(0, 1 - scan * scan)) * PUFF_R + 0.05;
      ring.position.set(at.x, at.y + scan * PUFF_R * 0.92, at.z);
      ring.scale.set(r, r, r * 0.35);
      ring.rotation.x = Math.PI / 2;
    },
  };
}

export interface Sparkles {
  /** @param level 0 = apagados; los destellos titilan alrededor de `at` en un radio `spread`. */
  update(t: number, level: number, at: ThreeNs.Vector3, spread: number): void;
}

/**
 * Destellos de cuatro puntas que titilan alrededor del vilano o de la estela de semillas.
 *
 * @returns control de los destellos.
 */
export function createSparkles(THREE: Three, own: Own, root: ThreeNs.Object3D): Sparkles {
  const mat = own(new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.95, depthWrite: false }));
  const ray = own(new THREE.BoxGeometry(0.16, 0.012, 0.012));
  const core = own(new THREE.SphereGeometry(0.02, 8, 6));
  const rnd = seeded(77);
  const stars = Array.from({ length: STARS }, () => {
    const s = flareStar(THREE, ray, core, mat);
    root.add(s);
    return { s, a: rnd() * Math.PI * 2, b: rnd() * 2 - 1, r: 0.6 + rnd() * 0.5, k: 1.3 + rnd() * 2 };
  });
  return {
    update(t, level, at, spread) {
      for (const st of stars) {
        const tw = Math.max(0, Math.sin(t * st.k + st.a * 3));
        st.s.visible = level > 0.01 && tw > 0.15;
        if (!st.s.visible) continue;
        st.s.position.set(at.x + Math.cos(st.a) * spread * st.r, at.y + st.b * spread * 0.8, at.z + Math.sin(st.a) * spread * st.r * 0.6 + 0.15);
        st.s.scale.setScalar(tw * level);
        st.s.rotation.z = t * 0.6 + st.a;
      }
    },
  };
}

export interface Bubbles {
  /** @param rate 0 = sin burbujas; 1 = hervor de fiesta. */
  update(dt: number, t: number, rate: number): void;
  reset(): void;
}

/**
 * Burbujas de cristal con su reflejo que suben del estanque.
 *
 * @returns control de las burbujas.
 */
export function createBubbles(THREE: Three, own: Own, root: ThreeNs.Object3D): Bubbles {
  const mat = glossy(THREE, own);
  const shell = mat(AQUA_LIGHT, 0.45, 260);
  const shine = own(new THREE.MeshBasicMaterial({ color: WHITE }));
  const ball = own(new THREE.SphereGeometry(1, 16, 12));
  const rnd = seeded(31);
  const list = Array.from({ length: BUBBLES }, (_, i) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(ball, shell));
    put(g, new THREE.Mesh(ball, shine), -0.3, 0.35, 0.55).scale.setScalar(0.25);
    g.visible = false;
    root.add(g);
    return { g, a: (i / BUBBLES) * Math.PI * 2 + rnd(), age: -rnd() * 3, life: 1.6 + rnd() * 1.4, size: 0.02 + rnd() * 0.03 };
  });
  return {
    update(dt, t, rate) {
      for (const b of list) {
        b.age += dt * (rate > 0 ? 1 : 3);
        if (b.age > b.life) b.age = rate > 0 ? -rnd() * (1.5 / rate) : -1;
        b.g.visible = b.age > 0 && rate > 0;
        if (!b.g.visible) continue;
        const u = b.age / b.life;
        b.g.position.set(Math.cos(b.a) * POND_R + Math.sin(t * 2 + b.a) * 0.04, POND_Y + u * (0.8 + rate * 0.9), Math.sin(b.a) * POND_R);
        b.g.scale.setScalar(b.size * (0.6 + u) * (1 - smooth(0.85, 1, u) * 0.9));
      }
    },
    reset() {
      for (const b of list) {
        b.age = -rnd() * 2;
        b.g.visible = false;
      }
    },
  };
}

export interface Rainbow {
  update(level: number): void;
}

/**
 * Arco iris de seis bandas detrás del jardín, con una nubecita blanca en cada pie.
 *
 * @returns control del arco iris.
 */
export function createRainbow(THREE: Three, own: Own, root: ThreeNs.Object3D): Rainbow {
  const group = new THREE.Group();
  group.position.set(1.5, DECK_Y, -1.1);
  group.rotation.y = -0.35;
  const bands = RAINBOW.map((c, k) => {
    const m = own(new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    group.add(new THREE.Mesh(own(new THREE.TorusGeometry(1.95 - k * 0.075, 0.04, 6, 56, Math.PI)), m));
    return m;
  });
  const puff = glossy(THREE, own)(WHITE, 0.95, 60);
  const ball = own(new THREE.SphereGeometry(1, 16, 12));
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i += 1) {
      put(group, new THREE.Mesh(ball, puff), side * 1.75 + (i - 1.5) * 0.14, 0.06 + (i % 2) * 0.07, 0.05).scale.setScalar(0.12 + (i % 2) * 0.05);
    }
  }
  group.visible = false;
  root.add(group);
  return {
    update(level) {
      group.visible = level > 0.01;
      group.scale.set(1, Math.max(0.0001, smooth(0, 0.6, level)), 1);
      for (const m of bands) m.opacity = level * 0.82;
      puff.opacity = level * 0.95;
    },
  };
}

export interface Storm {
  /** @param cloud cuánto se ha formado la nube; `rain` intensidad del chaparrón; `soak` cuánto se ha encharcado. */
  update(dt: number, t: number, cloud: number, rain: number, soak: number): void;
  reset(): void;
}

/**
 * Nube de lluvia gris azulada sobre el vilano, chaparrón de gotas finas, charco que crece en la cubierta y ondas.
 *
 * @returns control de la tormenta.
 */
export function createStorm(THREE: Three, own: Own, root: ThreeNs.Object3D): Storm {
  const mat = glossy(THREE, own);
  const cloud = new THREE.Group();
  const soft = (color: number) => {
    const m = mat(color, 0.97, 8);
    m.specular.set(0x5a6a7a);
    return m;
  };
  const grey = soft(STORM);
  const top = soft(0xdde8f2);
  const belly = soft(0x8597ab);
  const ball = own(new THREE.SphereGeometry(1, 18, 14));
  const lumps: [number, number, number, number, ThreeNs.Material][] = [
    [0, 0.02, 0, 0.27, top], [-0.27, -0.03, 0.04, 0.21, grey], [0.29, -0.03, -0.02, 0.22, grey], [0.12, 0.15, 0.03, 0.2, top],
    [-0.13, 0.12, -0.08, 0.19, top], [0.5, -0.07, 0.04, 0.15, grey], [-0.48, -0.08, -0.02, 0.14, grey], [0.02, -0.08, 0.13, 0.19, grey],
    [-0.3, -0.13, -0.05, 0.16, belly], [0.28, -0.14, 0.05, 0.16, belly], [0, -0.16, -0.04, 0.2, belly], [0.36, 0.08, -0.1, 0.14, top],
  ];
  for (const [x, y, z, r, m] of lumps) put(cloud, new THREE.Mesh(ball, m), x, y, z).scale.set(r, r * 0.78, r * 0.9);
  cloud.position.set(0.05, 2.35, 0.05);
  cloud.visible = false;
  root.add(cloud);

  const dropMat = own(new THREE.MeshBasicMaterial({ color: AQUA, transparent: true, opacity: 0.75, depthWrite: false }));
  const dropGeo = own(new THREE.BoxGeometry(0.007, 0.1, 0.007));
  const drops = own(new THREE.InstancedMesh(dropGeo, dropMat, DROPS));
  drops.frustumCulled = false;
  root.add(drops);
  const rnd = seeded(404);
  const rain = Array.from({ length: DROPS }, () => ({ x: (rnd() - 0.5) * 0.9, z: (rnd() - 0.5) * 0.6, y: rnd(), v: 0.8 + rnd() * 0.5 }));
  const m = new THREE.Matrix4();

  const puddleMat = mat(WATER, 0.7, 240);
  const puddle = put(root, new THREE.Mesh(own(new THREE.CircleGeometry(1, 32)), puddleMat), 0.04, DECK_Y + 0.008, 0.06);
  puddle.rotation.x = -Math.PI / 2;
  puddle.visible = false;
  const rippleGeo = own(new THREE.RingGeometry(0.88, 1, 32));
  const ripples = Array.from({ length: 5 }, (_, i) => {
    const rm = own(new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0, depthWrite: false }));
    const r = put(root, new THREE.Mesh(rippleGeo, rm), Math.cos(i * 1.7) * 0.4, DECK_Y + 0.012, Math.sin(i * 1.7) * 0.4);
    r.rotation.x = -Math.PI / 2;
    r.visible = false;
    return { r, rm, off: i * 0.37 };
  });

  return {
    update(dt, t, amount, pour, soak) {
      cloud.visible = amount > 0.01;
      cloud.scale.setScalar(Math.max(0.0001, amount));
      cloud.position.x = 0.05 + Math.sin(t * 0.6) * 0.04 * amount;
      drops.visible = pour > 0.01;
      if (drops.visible) {
        rain.forEach((d, i) => {
          d.y -= dt * d.v * 1.6;
          if (d.y < 0) d.y += 1;
          const y = DECK_Y + d.y * 2.15;
          m.makeTranslation(cloud.position.x + d.x, y, d.z + 0.05);
          if (y > cloud.position.y - 0.1) m.makeScale(0, 0, 0);
          drops.setMatrixAt(i, m);
        });
        drops.instanceMatrix.needsUpdate = true;
        dropMat.opacity = 0.75 * pour;
      }
      puddle.visible = soak > 0.01;
      puddle.scale.setScalar(Math.max(0.0001, soak * 0.45));
      puddleMat.opacity = 0.7 * soak;
      for (const r of ripples) {
        const u = (t * 0.8 + r.off) % 1;
        r.r.visible = pour > 0.01 || soak > 0.5;
        r.r.scale.setScalar(0.03 + u * 0.14);
        r.rm.opacity = (1 - u) * 0.85 * Math.max(pour, soak * 0.4);
      }
    },
    reset() {
      cloud.visible = false;
      drops.visible = false;
      puddle.visible = false;
      for (const r of ripples) r.r.visible = false;
    },
  };
}

export interface Gust {
  /** @param u avance de la ráfaga en [0, 1]; fuera de ese tramo se oculta. */
  update(at: ThreeNs.Vector3, u: number): void;
}

/**
 * Golpe de viento del éxito: un destello blanco y dos aros de cristal que se abren desde la cabezuela.
 *
 * @returns control de la ráfaga.
 */
export function createGust(THREE: Three, own: Own, root: ThreeNs.Object3D): Gust {
  const flashMat = own(new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0, depthWrite: false }));
  const flash = new THREE.Mesh(own(new THREE.SphereGeometry(1, 24, 16)), flashMat);
  const ringMat = glossy(THREE, own)(AQUA_LIGHT, 0.8, 260);
  ringMat.emissive.set(0x1a7ab0);
  const ringGeo = own(new THREE.TorusGeometry(1, 0.025, 8, 56));
  const rings = [0, 1].map((i) => {
    const r = new THREE.Mesh(ringGeo, ringMat);
    r.rotation.set(Math.PI / 2 - 0.3 + i * 0.6, 0.4 - i * 0.8, 0);
    return r;
  });
  const group = new THREE.Group();
  group.add(flash, ...rings);
  group.visible = false;
  root.add(group);
  return {
    update(at, u) {
      group.visible = u > 0 && u < 1;
      if (!group.visible) return;
      group.position.copy(at);
      flash.scale.setScalar(0.3 + u * 0.5);
      flashMat.opacity = (1 - u) ** 2 * 0.7;
      rings.forEach((r, i) => r.scale.setScalar(0.35 + u * (1.4 + i * 0.5)));
      ringMat.opacity = (1 - u) * 0.85;
    },
  };
}

export interface Splash {
  update(at: ThreeNs.Vector3 | null, u: number): void;
}

/**
 * Anillo de salpicadura que se abre en el agua donde cae el koi.
 *
 * @returns control de la salpicadura.
 */
export function createSplash(THREE: Three, own: Own, root: ThreeNs.Object3D): Splash {
  const mat = own(new THREE.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0, depthWrite: false }));
  const ring = put(root, new THREE.Mesh(own(new THREE.TorusGeometry(1, 0.12, 6, 28)), mat), 0, POND_Y + 0.01, 0);
  ring.rotation.x = Math.PI / 2;
  ring.visible = false;
  return {
    update(at, u) {
      ring.visible = at !== null && u < 1;
      if (!at || u >= 1) return;
      ring.position.set(at.x, POND_Y + 0.01, at.z);
      ring.scale.setScalar(0.02 + u * 0.1);
      mat.opacity = (1 - u) * 0.9;
    },
  };
}
