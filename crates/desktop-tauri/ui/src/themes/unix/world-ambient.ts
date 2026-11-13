/**
 * Ambiente animado por piel del Mundo: decorado de fondo con gramática de movimiento propia
 * (barrido de fósforo, cursor de celda, haces de luz, engranajes a saltos, espectro, ventana rebotando).
 * Todo procedural y barato: pocas mallas, materiales compartidos y sin asignaciones por frame.
 */
import type * as ThreeNs from 'three';
import type { WorldPalette } from './world-palette.ts';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

/** Estado del mundo que modula el ambiente en cada frame. */
export interface AmbientCtx {
  /** Torres trabajando ahora mismo. */
  busy: number;
  /** La torre activa está en fallo. */
  error: boolean;
  /** `prefers-reduced-motion`: el ambiente queda en reposo. */
  calm: boolean;
}

export interface Ambient {
  frame(dt: number, t: number, ctx: AmbientCtx): void;
}

type Builder = (THREE: Three, parent: ThreeNs.Object3D, own: Own, pal: WorldPalette) => Ambient;

/** Pseudoaleatorio determinista en [0,1) para repartir piezas sin `Math.random` (escenas reproducibles). */
function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Onda triangular 0..1..0 con periodo 2 (rebote sin ramas). */
function tri(u: number): number {
  return Math.abs((((u % 2) + 2) % 2) - 1);
}

/** Intensidad de actividad 0..1 a partir de las torres ocupadas. */
function drive(ctx: AmbientCtx): number {
  return Math.min(1, ctx.busy / 3);
}

/**
 * Nube de puntos que deriva en vertical y reaparece al salir de su caja.
 *
 * @param count cantidad de puntos.
 * @param box semiextensiones [x, alto, z] del volumen.
 * @returns puntos y el avance de la deriva (`speed` en unidades/s).
 */
function createMotes(
  THREE: Three,
  parent: ThreeNs.Object3D,
  own: Own,
  mat: ThreeNs.PointsMaterial,
  count: number,
  box: readonly [number, number, number],
): { points: ThreeNs.Points; step(dt: number, speed: number): void } {
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    arr[i * 3] = (rand(i * 3 + 1) * 2 - 1) * box[0];
    arr[i * 3 + 1] = rand(i * 3 + 2) * box[1];
    arr[i * 3 + 2] = (rand(i * 3 + 3) * 2 - 1) * box[2];
  }
  const geo = own(new THREE.BufferGeometry());
  const attr = new THREE.Float32BufferAttribute(arr, 3);
  geo.setAttribute('position', attr);
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  parent.add(points);
  return {
    points,
    step(dt, speed) {
      for (let i = 0; i < count; i += 1) {
        const y = arr[i * 3 + 1] + dt * speed * (0.5 + rand(i));
        arr[i * 3 + 1] = y > box[1] ? 0 : y;
      }
      attr.needsUpdate = true;
    },
  };
}

/**
 * Banco de peces koi que planean sobre la laguna en órbitas elípticas distintas.
 *
 * @param count cantidad de peces.
 * @returns `pose(t, speed)` coloca cada pez: avanza por su órbita, vira hacia donde nada y bate la cola.
 */
function createKoi(THREE: Three, parent: ThreeNs.Object3D, own: Own, count: number): { pose(t: number, speed: number): void } {
  // Cuerpo ahusado (cabeza redonda, pedúnculo fino) con manchas por color de vértice: una malla por librea.
  const coats: readonly (readonly [number, number, number])[] = [
    [0xfff4ea, 0xff7a2e, 0xe03a2c], [0xfff4ea, 0xe8452f, 0xff9a3c], [0xffd9a0, 0xff6a2a, 0xfff4ea], [0xfff4ea, 0xff8f2a, 0x2a2a30],
  ];
  const col = new THREE.Color();
  const bodies = coats.map(([base, p1, p2], c) => {
    const geo = own(new THREE.SphereGeometry(0.5, 24, 16));
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v += 1) {
      const x = pos.getX(v);
      const u = x + 0.5;
      const taper = Math.sqrt(Math.max(0, 1 - ((u - 0.62) / (u < 0.62 ? 0.62 : 0.38)) ** 2));
      const k = 0.2 + 0.8 * taper;
      const y = pos.getY(v);
      const z = pos.getZ(v);
      pos.setY(v, y * k * (y > 0 ? 1.05 : 0.85));
      pos.setZ(v, z * k);
      const n1 = Math.sin(x * 11 + c * 2.1) + Math.sin(z * 9 - x * 5 + c) * 0.8 + y * 3;
      const n2 = Math.sin(x * 17 - c * 1.3) * Math.cos(z * 12 + c * 2) + y * 1.5;
      col.setHex(n1 > 0.9 ? p1 : n2 > 0.55 ? p2 : base);
      colors.set([col.r, col.g, col.b], v * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  });
  const bodyMat = own(new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 110, specular: 0xffffff }));
  // Aletas planas y translúcidas: caudal de dos lóbulos, dorsal y pectoral.
  const fan = (draw: (s: ThreeNs.Shape) => void): ThreeNs.ShapeGeometry => {
    const shape = new THREE.Shape();
    draw(shape);
    return own(new THREE.ShapeGeometry(shape, 10));
  };
  const caudalGeo = fan((s) => {
    s.moveTo(0, 0.025).bezierCurveTo(-0.14, 0.05, -0.3, 0.3, -0.52, 0.34).bezierCurveTo(-0.46, 0.14, -0.4, 0.04, -0.36, 0);
    s.bezierCurveTo(-0.4, -0.04, -0.46, -0.16, -0.54, -0.3).bezierCurveTo(-0.3, -0.26, -0.14, -0.05, 0, -0.025).lineTo(0, 0.025);
  });
  const dorsalGeo = fan((s) => {
    s.moveTo(0.12, 0).bezierCurveTo(0.08, 0.1, -0.02, 0.2, -0.16, 0.2).bezierCurveTo(-0.14, 0.1, -0.16, 0.04, -0.2, 0).lineTo(0.12, 0);
  });
  const pectoralGeo = fan((s) => {
    s.moveTo(0, 0).bezierCurveTo(-0.04, -0.08, -0.14, -0.17, -0.26, -0.2).bezierCurveTo(-0.24, -0.1, -0.16, -0.02, -0.08, 0.02).lineTo(0, 0);
  });
  const finMats = coats.map(([, p1]) => own(new THREE.MeshPhongMaterial({
    color: p1, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false, shininess: 60,
  })));
  const eyeGeo = own(new THREE.SphereGeometry(0.5, 8, 6));
  const eyeMat = own(new THREE.MeshBasicMaterial({ color: 0x10141c }));
  const fish = Array.from({ length: count }, (_, i) => {
    const c = i % coats.length;
    const root = new THREE.Group();
    const body = new THREE.Mesh(bodies[c], bodyMat);
    body.scale.set(0.95, 0.34, 0.38);
    const tail = new THREE.Group();
    tail.position.x = -0.4;
    const caudal = new THREE.Group();
    caudal.position.x = -0.08;
    caudal.add(new THREE.Mesh(caudalGeo, finMats[c]));
    tail.add(caudal);
    const dorsal = new THREE.Mesh(dorsalGeo, finMats[c]);
    dorsal.position.set(-0.02, 0.1, 0);
    root.add(body, tail, dorsal);
    const flaps = [1, -1].map((side) => {
      const flap = new THREE.Group();
      flap.position.set(0.18, -0.05, side * 0.1);
      const fin = new THREE.Mesh(pectoralGeo, finMats[c]);
      fin.rotation.x = side * 1.15;
      flap.add(fin);
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.scale.setScalar(0.05);
      eye.position.set(0.3, 0.06, side * 0.105);
      root.add(flap, eye);
      return flap;
    });
    root.scale.setScalar(0.95 + rand(i + 11) * 0.5);
    parent.add(root);
    return { root, tail, caudal, flaps, phase: i * 1.9, rx: 2.4 + rand(i) * 4.5, rz: 1.8 + rand(i + 5) * 3.6, cy: 0.9 + rand(i + 3) * 1.8, w: 0.14 + rand(i + 7) * 0.08 };
  });
  return {
    pose(t, speed) {
      for (const f of fish) {
        const a = t * f.w * speed + f.phase;
        const x = Math.cos(a) * f.rx;
        const z = Math.sin(a) * f.rz;
        f.root.position.set(x, f.cy + Math.sin(a * 2.3) * 0.35, z);
        // Rumbo = tangente de la elipse (el pez mira hacia donde avanza); la onda de la cola se propaga al aleteo caudal.
        f.root.rotation.y = Math.atan2(-Math.cos(a) * f.rz, -Math.sin(a) * f.rx);
        f.root.rotation.z = Math.cos(a * 2.3) * 0.12;
        const wave = t * 6 * speed + f.phase;
        f.tail.rotation.y = Math.sin(wave) * 0.4;
        f.caudal.rotation.y = Math.sin(wave - 1.3) * 0.55;
        f.flaps[0].rotation.y = Math.sin(wave * 0.5) * 0.35;
        f.flaps[1].rotation.y = -Math.sin(wave * 0.5) * 0.35;
      }
    },
  };
}

const crt: Builder =(THREE, parent, own, pal) => {
  const sweepMat = own(new THREE.MeshBasicMaterial({
    color: pal.wire, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const sweep = new THREE.Mesh(own(new THREE.PlaneGeometry(50, 2.4)), sweepMat);
  sweep.rotation.x = -Math.PI / 2;
  sweep.position.y = 0.03;
  parent.add(sweep);
  const moteMat = own(new THREE.PointsMaterial({
    color: pal.packet, size: 0.07, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const motes = createMotes(THREE, parent, own, moteMat, 70, [14, 5, 14]);
  return {
    frame(dt, t, ctx) {
      sweepMat.color.setHex(ctx.error ? pal.moodAccent.error : pal.wire);
      if (ctx.calm) return;
      // Barrido de refresco: más rápido y brillante con carga.
      const rate = 0.1 + drive(ctx) * 0.12;
      sweep.position.z = ((t * rate) % 1) * 44 - 22;
      sweepMat.opacity = 0.05 + 0.04 * drive(ctx);
      moteMat.opacity = 0.45 + 0.2 * Math.sin(t * 17) * Math.sin(t * 3.1);
      motes.step(dt, 0.25);
    },
  };
};

const tui: Builder = (THREE, parent, own, pal) => {
  const cursorMat = own(new THREE.MeshBasicMaterial({ color: pal.edgeActive, transparent: true, opacity: 0.55, depthWrite: false }));
  const cursor = new THREE.Mesh(own(new THREE.BoxGeometry(0.5, 0.04, 0.9)), cursorMat);
  parent.add(cursor);
  const cellGeo = own(new THREE.BoxGeometry(0.5, 0.03, 0.5));
  const onMat = own(new THREE.MeshBasicMaterial({ color: pal.packet }));
  const offMat = own(new THREE.MeshBasicMaterial({ color: pal.gridMinor }));
  const cells = Array.from({ length: 24 }, (_, i) => {
    const c = new THREE.Mesh(cellGeo, offMat);
    c.position.set((i - 11.5) * 0.7, 0.02, -13);
    parent.add(c);
    return c;
  });
  return {
    frame(_dt, t, ctx) {
      if (ctx.calm) return;
      // Cursor de bloque que salta por celdas de la rejilla y parpadea.
      const step = Math.floor(t * 3);
      cursor.position.set(-9 + (step % 19), 0.03, -10 + (Math.floor(step / 19) % 14));
      cursor.visible = Math.floor(t * 2) % 2 === 0;
      // Línea de "tipeo": estela que recorre la fila; con carga se acelera.
      const head = Math.floor(t * (6 + drive(ctx) * 10)) % cells.length;
      cells.forEach((c, i) => {
        c.material = (head - i + cells.length) % cells.length < 4 ? onMat : offMat;
      });
    },
  };
};

const aero: Builder = (THREE, parent, own, pal) => {
  const shaftMat = own(new THREE.MeshBasicMaterial({
    color: 0xfff4c8, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  const shaftGeo = own(new THREE.PlaneGeometry(1.6, 16));
  const shafts = Array.from({ length: 4 }, (_, i) => {
    const s = new THREE.Mesh(shaftGeo, shaftMat);
    s.position.set(-9 + i * 6, 7, -8 - (i % 2) * 3);
    s.rotation.z = 0.35;
    parent.add(s);
    return s;
  });
  const sparkMat = own(new THREE.PointsMaterial({
    color: pal.packet, size: 0.1, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const sparks = createMotes(THREE, parent, own, sparkMat, 50, [12, 6, 12]);
  const koi = createKoi(THREE, parent, own, 7);
  return {
    frame(dt, t, ctx) {
      koi.pose(ctx.calm ? 0 : t, ctx.calm ? 0 : 1 + drive(ctx));
      if (ctx.calm) return;
      shafts.forEach((s, i) => {
        s.rotation.z = 0.35 + 0.08 * Math.sin(t * 0.25 + i * 1.7);
        s.position.x = -9 + i * 6 + Math.sin(t * 0.12 + i) * 0.8;
      });
      shaftMat.opacity = 0.055 + 0.025 * Math.sin(t * 0.4) + 0.02 * drive(ctx);
      sparkMat.opacity = 0.55 + 0.3 * Math.sin(t * 2.3);
      sparks.step(dt, 0.18 + 0.2 * drive(ctx));
    },
  };
};

const manivela: Builder = (THREE, parent, own, pal) => {
  const gearGeo = own(new THREE.CylinderGeometry(1, 1, 0.16, 8));
  const gearMat = own(new THREE.MeshBasicMaterial({ color: pal.wire }));
  const specs: readonly [number, number, number, number][] = [[-9, 1.6, -13, 1.1], [-6.6, 1.2, -13, 0.8], [8, 2.4, -14, 1.5]];
  const gears = specs.map(([x, y, z, r], i) => {
    const g = new THREE.Mesh(gearGeo, gearMat);
    g.scale.set(r, 1, r);
    g.rotation.x = Math.PI / 2;
    g.position.set(x, y, z);
    g.userData.dir = i % 2 === 0 ? 1 : -1;
    parent.add(g);
    return g;
  });
  const hopGeo = own(new THREE.BoxGeometry(0.14, 0.14, 0.14));
  const hops = Array.from({ length: 6 }, (_, i) => {
    const h = new THREE.Mesh(hopGeo, gearMat);
    h.position.set(-7 + i * 2.8, 0.1, 9 + rand(i) * 2);
    parent.add(h);
    return h;
  });
  return {
    frame(_dt, t, ctx) {
      if (ctx.calm) return;
      // Todo a saltos: engranajes en pasos de 22,5° y 1-bit hops a 4 pasos/s.
      const ticks = Math.floor(t * (3 + drive(ctx) * 3));
      gears.forEach((g) => {
        g.rotation.y = ticks * (Math.PI / 8) * g.userData.dir;
      });
      const beat = Math.floor(t * 4);
      hops.forEach((h, i) => {
        h.position.y = 0.1 + ((beat + i) % 6 === 0 ? 0.3 : 0);
      });
    },
  };
};

const llama: Builder = (THREE, parent, own, pal) => {
  const barGeo = own(new THREE.BoxGeometry(0.34, 1, 0.34));
  const barMat = own(new THREE.MeshBasicMaterial({
    color: pal.packet, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const bars = Array.from({ length: 32 }, (_, i) => {
    const b = new THREE.Mesh(barGeo, barMat);
    b.position.set((i - 15.5) * 0.55, 0.1, -13);
    parent.add(b);
    return b;
  });
  return {
    frame(_dt, time, ctx) {
      // En calma el espectro queda congelado en un instante fijo y bajo.
      const t = ctx.calm ? 0 : time;
      const gain = ctx.calm ? 0.15 : 0.3 + drive(ctx) * 0.9;
      barMat.color.setHex(ctx.error ? pal.moodAccent.error : pal.packet);
      bars.forEach((b, i) => {
        // Espectro de tres senos desfasados: parece señal real sin ser aleatorio.
        const wave = Math.abs(Math.sin(t * 3.1 + i * 0.5) * 0.6 + Math.sin(t * 5.3 + i * 1.3) * 0.4);
        const h = 0.08 + wave * 2.2 * gain * (ctx.calm ? 1 : 0.55 + 0.45 * Math.sin(i * 0.2 + 1));
        b.scale.y = h;
        b.position.y = h / 2;
      });
    },
  };
};

const turbo: Builder = (THREE, parent, own, pal) => {
  const box = own(new THREE.BoxGeometry(2.6, 0.04, 1.5));
  const win = new THREE.LineSegments(own(new THREE.EdgesGeometry(box)), own(new THREE.LineBasicMaterial({ color: pal.wire })));
  const shadow = new THREE.Mesh(box, own(new THREE.MeshBasicMaterial({ color: 0x000000 })));
  parent.add(win, shadow);
  return {
    frame(_dt, t, ctx) {
      // Ventana tipo protector de pantalla: rebota en diagonal a 4 pasos/s.
      const s = ctx.calm ? 0 : Math.floor(t * 4);
      const x = -9 + 18 * tri(s * 0.045);
      const z = -9 + 18 * tri(s * 0.033 + 0.4);
      win.position.set(x, 0.05, z);
      shadow.position.set(x + 0.22, 0.03, z + 0.22);
    },
  };
};

const BUILDERS: Partial<Record<WorldPalette['form'], Builder>> = { crt, tui, aero, manivela, llama, turbo };

/**
 * Crea el ambiente de una piel de Mundo.
 *
 * @param form forma del paisaje (`pal.form`).
 * @param parent grupo al que se añade el decorado.
 * @param own registra recursos para liberarlos con la escena.
 * @returns el ambiente o `null` si la forma no tiene (FSN).
 */
export function createAmbient(THREE: Three, pal: WorldPalette, parent: ThreeNs.Object3D, own: Own): Ambient | null {
  const build = BUILDERS[pal.form];
  return build ? build(THREE, parent, own, pal) : null;
}
