/**
 * Ciudad isométrica del diario del Consejo en three.js (cámara ortográfica, baja resolución a propósito): crece con el
 * trabajo, se incendia con los errores y se reconstruye al reintentar. Solo se carga con la piel activa
 * (`diario.ts` la importa bajo demanda) y se libera con `dispose`.
 */
import * as THREE from 'three';

/** Climas que la ciudad distingue (el resto de estados de sesión se reducen a uno de estos, ver `diario.ts`). */
export type Climate = 'trabajando' | 'permiso' | 'vacio' | 'error';

/** Control de la escena. */
export interface City {
  /** Cambia el clima (cielo, luz, incendios, obras). */
  setClimate(climate: Climate): void;
  /** Con `true` corre el bucle de animación (el llamador lo pide solo con motion completo); con `false` asienta el estado y deja un único fotograma. */
  setAnimated(animated: boolean): void;
  /** Para el bucle sin liberar la escena (ventana sin foco). */
  pause(): void;
  /** Libera renderer, geometrías y materiales. */
  dispose(): void;
}

/** Opciones de creación. */
export interface CityOptions {
  /** Resolución interna del lienzo. */
  w: number;
  h: number;
  /** Ms mínimos entre fotogramas. */
  frameMs: number;
  /** Se consulta en cada fotograma: `false` (movimiento reducido o ventana sin foco) detiene el bucle. */
  motion(): boolean;
}

interface Slot {
  x: number;
  z: number;
  top: number;
  zone: number;
  hgt: number;
  s: number;
  t: number;
  burnt: boolean;
  at: number;
  body: THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>;
  roof: THREE.Mesh;
}

interface Fire {
  b: Slot;
  f1: THREE.Mesh;
  f2: THREE.Mesh;
  sm: THREE.Mesh;
  ph: number;
}

interface Car {
  m: THREE.Mesh;
  axis: number;
  p: number;
  v: number;
}

/** Lado de la rejilla de manzanas. */
const N = 10;
const HALF = (N - 1) / 2;
const SKY: Record<Climate, number> = { trabajando: 0x8fc1e3, permiso: 0xe0a56a, vacio: 0x1a2147, error: 0x6a3f3a };
const LIGHT: Record<Climate, [number, number, number]> = {
  trabajando: [0xffffff, 0.75, 0.85],
  permiso: [0xffd9a0, 0.7, 0.7],
  vacio: [0x8a9cff, 0.55, 0.3],
  error: [0xff9a80, 0.6, 0.6],
};
const ZONES = [0xe8d9a8, 0x6aa7e0, 0xe0b73c, 0xd7e6ef];
const ROOF = 0x7a5a4a;
const BURNT = 0x2a2220;
/** Fracción de manzanas edificadas al arrancar y manzanas que crecen cada ciclo de obras. */
const START_BUILT = 0.55;
const GROW_EVERY_S = 2.6;
const QUAKE_S = 1.3;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const isRoad = (i: number, j: number): boolean => i === 5 || j === 4;
const isWater = (i: number, j: number): boolean => i <= 1 && j <= 2;

/**
 * Crea la ciudad dentro de `canvas`.
 *
 * @param canvas lienzo destino.
 * @param opt resolución interna y ritmo de fotogramas.
 * @returns control de la escena.
 * @throws Error si el navegador no puede crear un contexto WebGL.
 */
export function createCity(canvas: HTMLCanvasElement, opt: CityOptions): City {
  const { w, h } = opt;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  const scene = new THREE.Scene();
  const view = 6.2;
  const aspect = w / h;
  const cam = new THREE.OrthographicCamera(-view * aspect, view * aspect, view, -view, 0.1, 80);
  const camBase = new THREE.Vector3(12, 12, 12);
  cam.position.copy(camBase);
  cam.lookAt(0, 0.4, 0);
  const amb = new THREE.AmbientLight(0xffffff, 0.75);
  const sun = new THREE.DirectionalLight(0xffffff, 0.85);
  sun.position.set(6, 12, 4);
  scene.add(amb, sun);

  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(item: T): T => {
    owned.push(item);
    return item;
  };
  const geo = own(new THREE.BoxGeometry(1, 1, 1));
  const mat = (color: number): THREE.MeshLambertMaterial => own(new THREE.MeshLambertMaterial({ color }));

  const world = new THREE.Group();
  scene.add(world);
  const slots: Slot[] = [];
  const fires: Fire[] = [];
  const cars: Car[] = [];
  const roofMat = mat(ROOF);

  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = i - HALF;
      const z = j - HALF;
      const water = isWater(i, j);
      const road = isRoad(i, j);
      const th = water ? 0.15 : road ? 0.3 : 0.34 + ((i * 7 + j * 3) % 5) * 0.03;
      const ground = water ? 0x3f8fd4 : road ? 0x4a4d52 : [0x3e9a5b, 0x378c52, 0x44a362][(i + j) % 3];
      const tile = new THREE.Mesh(geo, mat(ground));
      tile.scale.set(1, th, 1);
      tile.position.set(x, th / 2 - 0.1, z);
      world.add(tile);
      if (!water && !road && (i + j) % 7 !== 3) {
        const zone = ZONES[(i * 3 + j * 5) % 4];
        const body = new THREE.Mesh(geo, mat(zone));
        const roof = new THREE.Mesh(geo, roofMat);
        body.add(roof);
        world.add(body);
        slots.push({ x, z, top: th - 0.1, zone, hgt: rnd(0.5, 2.3), s: 0, t: 0, burnt: false, at: 0, body, roof });
      }
    }
  }

  /**
   * Sitúa y escala el edificio según su escala actual `s`.
   *
   * @param b manzana a recolocar.
   */
  function place(b: Slot): void {
    const hh = Math.max(0.001, b.hgt * b.s);
    b.body.scale.set(0.72, hh, 0.72);
    b.body.position.set(b.x, b.top + hh / 2, b.z);
    b.body.visible = b.s > 0.01;
    b.roof.scale.set(1.12, 0.12 / hh, 1.12);
    b.roof.position.y = 0.5;
  }
  slots.forEach(place);

  const order = slots.map((_, i) => i).sort(() => Math.random() - 0.5);
  let built = 0;
  const grow = (n = 1): void => {
    for (let q = 0; q < n && built < order.length; q++) slots[order[built++]].t = 1;
  };
  grow(Math.round(slots.length * START_BUILT));

  const carGeo = own(new THREE.BoxGeometry(0.22, 0.12, 0.12));
  for (let q = 0; q < 6; q++) {
    const m = new THREE.Mesh(carGeo, mat([0xff5a4a, 0xffd23f, 0xffffff][q % 3]));
    world.add(m);
    cars.push({ m, axis: q % 2, p: rnd(-HALF, HALF), v: (q % 2 ? 1 : -1) * rnd(0.8, 1.4) });
  }
  const flameGeo = own(new THREE.ConeGeometry(0.28, 0.9, 5));
  const flameMat = own(new THREE.MeshBasicMaterial({ color: 0xff8a1f }));
  const flameMat2 = own(new THREE.MeshBasicMaterial({ color: 0xffe14a }));
  const smokeMat = own(new THREE.MeshBasicMaterial({ color: 0x2c2a2e, transparent: true, opacity: 0.7 }));

  let climate: Climate = 'trabajando';
  let t0 = performance.now();
  let running = false;
  let raf = 0;
  let last = 0;
  let tgrow = 0;
  let quakeAt = -9;
  let disposed = false;

  const applyClimate = (): void => {
    renderer.setClearColor(SKY[climate]);
    const [c, ai, si] = LIGHT[climate];
    amb.color.set(c);
    amb.intensity = ai;
    sun.intensity = si;
    sun.color.set(c);
    const glow = climate === 'vacio';
    for (const b of slots) b.body.material.emissive.set(glow && !b.burnt ? 0x5a4a1a : 0x000000);
  };
  applyClimate();

  /** Prende fuego a unas cuantas manzanas construidas. */
  function ignite(): void {
    const live = slots.filter((b) => b.t === 1 && b.s > 0.6).sort(() => Math.random() - 0.5).slice(0, 5);
    for (const b of live) {
      b.burnt = true;
      b.body.material.color.set(BURNT);
      const f1 = new THREE.Mesh(flameGeo, flameMat);
      const f2 = new THREE.Mesh(flameGeo, flameMat2);
      const sm = new THREE.Mesh(geo, smokeMat);
      f2.scale.setScalar(0.55);
      sm.scale.setScalar(0.35);
      world.add(f1, f2, sm);
      fires.push({ b, f1, f2, sm, ph: rnd(0, 6) });
    }
  }

  /**
   * Apaga los incendios y programa la reconstrucción de las manzanas quemadas.
   *
   * @param now reloj de la escena en segundos.
   */
  function extinguish(now: number): void {
    for (const f of fires) {
      world.remove(f.f1, f.f2, f.sm);
      f.b.t = 0;
      f.b.at = now + 0.4 + Math.random() * 0.9;
    }
    fires.length = 0;
  }

  /**
   * Avanza la simulación.
   *
   * @param dt segundos desde el fotograma anterior.
   * @param now reloj de la escena en segundos.
   */
  function update(dt: number, now: number): void {
    if (climate === 'trabajando' && now - tgrow > GROW_EVERY_S) {
      tgrow = now;
      grow();
    }
    for (const b of slots) {
      if (b.t === 0 && b.at && now >= b.at && b.burnt) {
        b.burnt = false;
        b.body.material.color.set(b.zone);
        b.t = 1;
        b.at = 0;
      }
      const d = b.t - b.s;
      b.s += Math.abs(d) < 0.004 ? d : d * Math.min(1, dt * 3.2);
      place(b);
    }
    for (const c of cars) {
      const sp = climate === 'trabajando' ? 1 : climate === 'error' ? 0 : 0.35;
      c.p += c.v * dt * sp;
      if (c.p > HALF + 0.6) c.p = -HALF - 0.6;
      if (c.p < -HALF - 0.6) c.p = HALF + 0.6;
      if (c.axis) c.m.position.set(5 - HALF + 0.12, 0.28, c.p);
      else c.m.position.set(c.p, 0.28, 4 - HALF - 0.12);
      c.m.rotation.y = c.axis ? 0 : Math.PI / 2;
      c.m.visible = climate !== 'error' || sp > 0;
    }
    for (const f of fires) {
      const fl = 0.8 + 0.35 * Math.sin(now * 14 + f.ph);
      const top = f.b.top + f.b.hgt * f.b.s;
      f.f1.position.set(f.b.x, top + 0.2, f.b.z);
      f.f1.scale.set(fl, fl * 1.1, fl);
      f.f2.position.set(f.b.x + 0.05, top + 0.1, f.b.z);
      f.f2.scale.setScalar(0.5 + 0.25 * Math.sin(now * 19 + f.ph));
      const k = (now * 0.6 + f.ph) % 1;
      f.sm.position.set(f.b.x + k * 0.5, top + 0.6 + k * 2.4, f.b.z - k * 0.3);
      f.sm.scale.setScalar(0.3 + k * 0.5);
    }
    cam.position.copy(camBase);
    if (climate === 'error' && now - quakeAt < QUAKE_S) {
      const a = (1 - (now - quakeAt) / QUAKE_S) * 0.22;
      cam.position.x += Math.sin(now * 60) * a;
      cam.position.y += Math.cos(now * 73) * a;
    }
  }

  const clock = (): number => (performance.now() - t0) / 1000;

  function frame(ts: number): void {
    if (!running) return;
    if (!opt.motion()) {
      running = false;
      return;
    }
    raf = requestAnimationFrame(frame);
    if (document.hidden || ts - last < opt.frameMs) return;
    const dt = Math.min(0.1, (ts - last) / 1000);
    last = ts;
    update(dt, clock());
    renderer.render(scene, cam);
  }

  /** Asienta el estado de golpe y dibuja un único fotograma (movimiento reducido). */
  function still(): void {
    for (const b of slots) {
      b.s = b.t;
      place(b);
    }
    update(0.016, clock());
    renderer.render(scene, cam);
  }

  return {
    setClimate(next) {
      if (disposed) return;
      const prev = climate;
      climate = next;
      applyClimate();
      const now = clock();
      if (next === 'error' && prev !== 'error') {
        ignite();
        quakeAt = now;
      }
      if (prev === 'error' && next !== 'error') extinguish(now);
      if (next === 'trabajando') grow(2);
      if (!running) {
        if (prev === 'error' && next !== 'error') {
          for (const b of slots) {
            if (!b.burnt) continue;
            b.burnt = false;
            b.body.material.color.set(b.zone);
            b.t = 1;
          }
        }
        still();
      }
    },
    setAnimated(animated) {
      if (disposed) return;
      cancelAnimationFrame(raf);
      running = animated;
      last = 0;
      if (animated) raf = requestAnimationFrame(frame);
      else still();
    },
    pause() {
      running = false;
      cancelAnimationFrame(raf);
    },
    dispose() {
      disposed = true;
      running = false;
      cancelAnimationFrame(raf);
      owned.forEach((o) => o.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
