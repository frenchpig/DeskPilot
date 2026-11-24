/**
 * Mesa de dados de Expediente (three.js): dos d6 de papel bajo la lámpara. Ruedan con rebotes hasta la cara pedida,
 * se rompen en esquirlas ante un fallo crítico y se recomponen al reintentar. Este módulo no importa three: recibe el
 * módulo ya cargado de forma diferida (ver `table.ts`), para que no entre en el JS inicial.
 */
import type * as ThreeNs from 'three';
import { MOTION as M } from './motion.config.ts';

type Three = typeof ThreeNs;
/** Constructor de `RoundedBoxGeometry` (viene de `three/addons`, cargado junto a three). */
export type RoundedBoxCtor = new (w: number, h: number, d: number, segments: number, radius: number) => ThreeNs.BufferGeometry;

const PAPER = '#efe3c2';
const INK = '#2b2118';
const WINE = '#a8402f';
const NIGHT = 0x0b1a26;
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const NORMALS: Record<number, [number, number, number]> = { 1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1] };
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

/** Opciones de la escena. */
export interface DiceOptions {
  /** Activa el travelling lento de Ship it. */
  ship?: boolean;
  /** Posición de la cámara. */
  camera?: [number, number, number];
  /** Indica si el movimiento está apagado (reduce, `data-motion=none`, sin foco). */
  calm: () => boolean;
}

/** Control de una mesa de dados. */
export interface DiceScene {
  /** Arranca o detiene el bucle de dibujo. */
  setActive(on: boolean): void;
  /** Tira los dados hasta las caras pedidas y avisa al terminar. */
  roll(values: number[], ms?: number, done?: () => void): void;
  /** Tirada fatal: dos unos, rojo y estallido; avisa en el impacto. */
  crash(onImpact?: () => void): void;
  /** Recompone las esquirlas y vuelve a tirar. */
  repair(done?: () => void): void;
  /** Coloca los dados sin animar. */
  pose(values: number[]): void;
  /** Vuelve a la mesa en reposo. */
  reset(): void;
  /** Libera renderer, geometrías, materiales y texturas. */
  dispose(): void;
}

interface Roll {
  t0: number;
  dur: number;
  axis: ThreeNs.Vector3;
  spin: number;
  fromPos: ThreeNs.Vector3;
  qEnd: ThreeNs.Quaternion;
}
interface Die {
  mesh: ThreeNs.Mesh;
  anim: Roll | null;
  home: ThreeNs.Vector3;
}
interface Shard {
  m: ThreeNs.Mesh;
  v: ThreeNs.Vector3;
  w: ThreeNs.Vector3;
  home: ThreeNs.Vector3;
  at: ThreeNs.Vector3 | null;
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const easeOut = (p: number): number => 1 - (1 - p) ** 3;

/**
 * Textura de una cara: papel viejo con manchas y los puntos del valor (el 1 va en vino, como el sello).
 *
 * @param T módulo three.
 * @param value valor de la cara (1-6).
 * @param base color de fondo.
 * @returns textura de canvas.
 */
function faceTexture(T: Three, value: number, base: string): ThreeNs.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(120,90,40,${Math.random() * 0.07})`;
    g.beginPath();
    g.arc(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 14, 0, 7);
    g.fill();
  }
  g.strokeStyle = 'rgba(60,40,20,.35)';
  g.lineWidth = 3;
  g.strokeRect(2, 2, 124, 124);
  g.fillStyle = value === 1 ? WINE : INK;
  for (const [x, y] of PIPS[value]) {
    g.beginPath();
    g.arc(64 + x * 30, 64 + y * 30, value === 1 ? 17 : 11, 0, 7);
    g.fill();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

/** Textura de la mesa: tapete azul noche con motas ocre. */
function tableTexture(T: Three): ThreeNs.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const gr = g.createRadialGradient(128, 110, 10, 128, 128, 190);
  gr.addColorStop(0, '#2c4a55');
  gr.addColorStop(1, '#0d1f2a');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(232,176,72,${Math.random() * 0.05})`;
    g.beginPath();
    g.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 20, 0, 7);
    g.fill();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

/**
 * Crea una mesa de dados en un canvas.
 *
 * @param T módulo three ya cargado.
 * @param RoundedBox constructor de `RoundedBoxGeometry` ya cargado.
 * @param canvas lienzo con `width`/`height` ya fijados.
 * @param opt opciones de la escena.
 * @returns control de la mesa.
 * @throws si el navegador no puede crear un contexto WebGL (el llamante debe atrapar y seguir sin dados).
 */
export function createDiceScene(T: Three, RoundedBox: RoundedBoxCtor, canvas: HTMLCanvasElement, opt: DiceOptions): DiceScene {
  const W = canvas.width;
  const H = canvas.height;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.setClearColor(NIGHT, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(36, W / H, 0.1, 30);
  const camBase = new T.Vector3(...(opt.camera ?? [0, 3.4, 4.4]));
  cam.position.copy(camBase);
  cam.lookAt(0, -0.2, 0);

  scene.add(new T.AmbientLight(0xffe2b0, 0.55));
  const lamp = new T.SpotLight(0xffd699, 90, 14, 0.55, 0.6, 1.6);
  lamp.position.set(-2.2, 5, 1.6);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(512, 512);
  lamp.shadow.bias = -0.0008;
  scene.add(lamp, lamp.target);
  const fill = new T.DirectionalLight(0x6ec3eb, 0.35);
  fill.position.set(3, 2, -2);
  scene.add(fill);

  const table = new T.Mesh(new T.PlaneGeometry(14, 14), new T.MeshStandardMaterial({ map: tableTexture(T), roughness: 1 }));
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.5;
  table.receiveShadow = true;
  scene.add(table);

  const motes = ((): ThreeNs.Points => {
    const n = 70;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p[i * 3] = (Math.random() - 0.5) * 5;
      p[i * 3 + 1] = Math.random() * 3.2 - 0.3;
      p[i * 3 + 2] = (Math.random() - 0.5) * 4;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(p, 3));
    const pts = new T.Points(g, new T.PointsMaterial({ color: 0xffe2b0, size: 0.03, transparent: true, opacity: 0.55, depthWrite: false }));
    scene.add(pts);
    return pts;
  })();

  const UP = new T.Vector3(0, 1, 0);
  /** Orientación final con la cara `v` hacia arriba y un giro aleatorio sobre el eje vertical. */
  const finalQuat = (v: number, yaw = (Math.random() - 0.5) * 1.1): ThreeNs.Quaternion => {
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(...NORMALS[v]), UP);
    return new T.Quaternion().setFromAxisAngle(UP, yaw).multiply(q);
  };
  const faceMats = (base: string): ThreeNs.MeshStandardMaterial[] =>
    FACE_VALUES.map((v) => new T.MeshStandardMaterial({ map: faceTexture(T, v, base), roughness: 0.78, metalness: 0 }));

  const geo = new RoundedBox(1, 1, 1, 3, 0.13);
  const paper = faceMats(PAPER);
  const wine = faceMats('#c6604e');
  const count = 2;
  const rest = (i: number): ThreeNs.Vector3 => new T.Vector3((i - (count - 1) / 2) * 1.35, 0, i % 2 ? 0.25 : -0.15);
  const dice: Die[] = Array.from({ length: count }, (_, i) => {
    const mesh = new T.Mesh(geo, paper);
    mesh.castShadow = true;
    mesh.position.copy(rest(i));
    scene.add(mesh);
    mesh.quaternion.copy(finalQuat(i % 2 ? 4 : 2, 0.3 * (i + 1)));
    return { mesh, anim: null, home: rest(i) };
  });

  const shardMat = [new T.MeshStandardMaterial({ color: '#c6604e', roughness: 0.8 }), new T.MeshStandardMaterial({ color: '#efe3c2', roughness: 0.85 })];
  const shards: Shard[] = [];
  let mode: 'idle' | 'rolling' | 'shards' | 'repair' = 'idle';
  let modeT0 = 0;
  let onModeDone: (() => void) | null = null;
  let active = false;
  let raf = 0;
  let timer = 0;
  let disposed = false;
  const t0 = performance.now();
  let last = t0;
  let doneCb: (() => void) | null = null;

  const later = (fn: () => void, ms: number): void => {
    timer = window.setTimeout(() => {
      if (!disposed) fn();
    }, ms);
  };

  /** Dibuja un fotograma (lámpara que parpadea y motas a la deriva). */
  function render(t: number): void {
    lamp.intensity = 90 + Math.sin(t * 3.1) * 3 + Math.sin(t * 7.7) * 1.5;
    motes.rotation.y = t * 0.02;
    motes.position.y = Math.sin(t * 0.3) * 0.12;
    if (opt.ship) {
      const p = clamp01(t / 6);
      cam.position.set(camBase.x, camBase.y - p * 1.1, camBase.z - p * 1.5);
      cam.lookAt(0, -0.2, 0);
    }
    renderer.render(scene, cam);
  }

  function roll(values: number[], ms: number = M.roll.ms, done?: () => void): void {
    if (opt.calm()) {
      pose(values);
      later(() => done?.(), 0);
      return;
    }
    const now = performance.now();
    dice.forEach((d, i) => {
      const axis = new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      d.anim = {
        t0: now + i * ms * M.roll.gap,
        dur: ms * (1 + i * 0.1),
        axis,
        spin: M.roll.spin * (0.8 + Math.random() * 0.5),
        fromPos: new T.Vector3(-3.2 + Math.random() * 1.2, 1.4 + Math.random() * 0.6, 1.6 - Math.random() * 1.2),
        qEnd: finalQuat(values[i] ?? 1),
      };
      d.mesh.visible = true;
      d.mesh.material = paper;
    });
    mode = 'rolling';
    doneCb = done ?? null;
  }

  function breakDice(): void {
    for (const d of dice) {
      d.mesh.visible = false;
      for (let s = 0; s < 14; s++) {
        const size = 0.16 + Math.random() * 0.3;
        const m = new T.Mesh(new T.BoxGeometry(size, size * (0.4 + Math.random() * 0.5), size * (0.5 + Math.random() * 0.6)), shardMat[s % 3 ? 1 : 0]);
        m.castShadow = true;
        m.position.copy(d.mesh.position).add(new T.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5));
        m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        scene.add(m);
        shards.push({
          m,
          v: new T.Vector3((Math.random() - 0.5) * M.shatter.spread, 1.5 + Math.random() * 2.4, (Math.random() - 0.5) * M.shatter.spread),
          w: new T.Vector3(Math.random() * 9 - 4.5, Math.random() * 9 - 4.5, Math.random() * 9 - 4.5),
          home: d.home.clone(),
          at: null,
        });
      }
    }
    mode = 'shards';
    modeT0 = performance.now();
  }

  function clearShards(): void {
    for (const s of shards) {
      scene.remove(s.m);
      s.m.geometry.dispose();
    }
    shards.length = 0;
  }

  function crash(onImpact?: () => void): void {
    if (opt.calm()) {
      pose([1, 1]);
      for (const d of dice) d.mesh.material = wine;
      render(0);
      onImpact?.();
      return;
    }
    roll([1, 1], 900, () => {
      for (const d of dice) d.mesh.material = wine;
      later(() => {
        breakDice();
        onImpact?.();
      }, 260);
    });
  }

  function repair(done?: () => void): void {
    if (mode !== 'shards') {
      roll([5, 4], 900, done);
      return;
    }
    for (const s of shards) s.at = s.m.position.clone();
    mode = 'repair';
    modeT0 = performance.now();
    onModeDone = () => {
      clearShards();
      roll([5, 4], 900, done);
    };
  }

  function pose(values: number[]): void {
    clearShards();
    mode = 'idle';
    dice.forEach((d, i) => {
      d.anim = null;
      d.mesh.visible = true;
      d.mesh.material = paper;
      d.mesh.position.copy(d.home);
      d.mesh.quaternion.copy(finalQuat(values[i] ?? 1, 0.25 * (i + 1)));
    });
    render(0);
  }

  function reset(): void {
    clearShards();
    mode = 'idle';
    for (const d of dice) {
      d.anim = null;
      d.mesh.visible = true;
      d.mesh.material = paper;
      d.mesh.position.copy(d.home);
    }
  }

  function updateRoll(now: number): void {
    let live = false;
    for (const d of dice) {
      const a = d.anim;
      if (!a) continue;
      const p = clamp01((now - a.t0) / a.dur);
      if (p < 1) live = true;
      const e = easeOut(p);
      const bounce = Math.abs(Math.sin(p * Math.PI * M.roll.bounces)) * (1 - p) ** 1.6 * 1.3;
      d.mesh.position.set(
        a.fromPos.x + (d.home.x - a.fromPos.x) * e,
        d.home.y + (1 - e) * (a.fromPos.y - d.home.y) * 0.4 + bounce,
        a.fromPos.z + (d.home.z - a.fromPos.z) * e,
      );
      d.mesh.quaternion.copy(a.qEnd).multiply(new T.Quaternion().setFromAxisAngle(a.axis, a.spin * (1 - e) ** 1.4));
      if (p >= 1) d.anim = null;
    }
    if (!live && mode === 'rolling') {
      mode = 'idle';
      const cb = doneCb;
      doneCb = null;
      cb?.();
    }
  }

  function updateShards(dt: number, now: number): void {
    if (mode === 'shards') {
      for (const s of shards) {
        s.v.y -= M.shatter.gravity * dt;
        s.m.position.addScaledVector(s.v, dt);
        s.m.rotation.x += s.w.x * dt;
        s.m.rotation.y += s.w.y * dt;
        s.m.rotation.z += s.w.z * dt;
        if (s.m.position.y < -0.38) {
          s.m.position.y = -0.38;
          s.v.y *= -0.3;
          s.v.x *= 0.82;
          s.v.z *= 0.82;
          s.w.multiplyScalar(0.8);
        }
      }
    } else if (mode === 'repair') {
      const p = clamp01((now - modeT0) / M.repair.ms);
      const e = p * p * (3 - 2 * p);
      for (const s of shards) {
        if (!s.at) continue;
        s.m.position.lerpVectors(s.at, s.home, e);
        s.m.scale.setScalar(1 - e * 0.7);
      }
      if (p >= 1) {
        const cb = onModeDone;
        onModeDone = null;
        cb?.();
      }
    }
  }

  function frame(now: number): void {
    if (!active) return;
    raf = requestAnimationFrame(frame);
    const settled = !opt.ship && (mode === 'idle' || (mode === 'shards' && now - modeT0 > M.shatter.ms));
    if (document.hidden || now - last < (settled ? M.scene.idleMs : M.scene.frameMs)) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    updateRoll(now);
    updateShards(dt, now);
    render((now - t0) / 1000);
  }

  function setActive(on: boolean): void {
    if (on === active || disposed) return;
    active = on;
    cancelAnimationFrame(raf);
    if (!on) return;
    last = performance.now();
    if (opt.calm()) render(0);
    else raf = requestAnimationFrame(frame);
  }

  function dispose(): void {
    disposed = true;
    active = false;
    cancelAnimationFrame(raf);
    window.clearTimeout(timer);
    clearShards();
    scene.traverse((o) => {
      const mesh = o as ThreeNs.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    [...paper, ...wine, ...shardMat, table.material as ThreeNs.Material].forEach((m) => {
      (m as ThreeNs.MeshStandardMaterial).map?.dispose();
      m.dispose();
    });
    (motes.material as ThreeNs.Material).dispose();
    geo.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  render(0);
  return { setActive, roll, crash, repair, pose, reset, dispose };
}
