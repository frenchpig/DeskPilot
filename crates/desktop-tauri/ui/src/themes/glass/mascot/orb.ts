/**
 * Piezas three.js del Thinking Orb de Neo Wiwo: sombreadores del cuerpo y de las esquirlas, geometría de fractura, nube
 * orbital y anillos. Solo lo importa `controller.ts`, que a su vez se carga bajo demanda con la piel activa.
 */
import * as THREE from 'three';

export const BLUE = 0x4242ff;
export const LIME = 0x3bff00;

export const SPHERE_VS = `
uniform float uTime, uWobble, uJit;
varying vec3 vN, vV, vP;
void main() {
  vec3 p = position;
  float w = sin(p.y * 4.0 + uTime * 2.1) * 0.5 + sin(p.x * 5.0 - uTime * 1.7) * 0.5 + sin(p.z * 6.0 + uTime * 2.7) * 0.5;
  p += normal * w * 0.045 * uWobble;
  p += normal * (fract(sin(dot(p.xy + uTime, vec2(12.9, 78.2))) * 43758.5) - 0.5) * 0.04 * uJit;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz; vP = p;
  gl_Position = projectionMatrix * mv;
}`;

const SHADE = `
vec3 orbShade(vec3 n, vec3 v, vec3 pos, float time, float speed, float glow, float err) {
  vec3 l = normalize(vec3(-0.5, 0.8, 0.7));
  float ndl = clamp(dot(n, l) * 0.5 + 0.5, 0.0, 1.0);
  float f = pow(1.0 - max(dot(n, v), 0.0), 2.4);
  float sw = sin(pos.y * 5.0 + time * speed + sin(pos.x * 4.0 - time * speed * 0.7) * 1.6) * 0.5 + 0.5;
  vec3 deep = vec3(0.145, 0.145, 0.784), blue = vec3(0.259, 0.259, 1.0), lav = vec3(0.847, 0.847, 1.0), mid = vec3(0.431, 0.431, 1.0), lime = vec3(0.231, 1.0, 0.0);
  vec3 c = mix(deep, blue, ndl);
  c = mix(c, mid, sw * 0.35 * glow);
  c += lime * f * 0.9 * glow;
  float spec = pow(max(dot(reflect(-l, n), v), 0.0), 38.0);
  c += lav * spec * 0.9;
  c = mix(c, lav, pow(max(dot(n, l), 0.0), 12.0) * 0.25);
  vec3 ec = mix(vec3(0.35, 0.05, 0.05), vec3(0.70, 0.15, 0.12), ndl) + vec3(1.0, 0.5, 0.4) * f * 0.5 + lav * spec * 0.5;
  return mix(c, ec, err);
}`;

export const SPHERE_FS = `
uniform float uTime, uErr, uGlow, uSpeed, uAlpha;
varying vec3 vN, vV, vP;
${SHADE}
void main() { gl_FragColor = vec4(orbShade(normalize(vN), normalize(vV), vP, uTime, uSpeed, uGlow, uErr), uAlpha); }`;

export const SHARD_VS = `
uniform float uF, uTime;
attribute vec3 aC; attribute float aR;
varying vec3 vN, vV, vP;
vec3 rot(vec3 p, vec3 ax, float a) { return p * cos(a) + cross(ax, p) * sin(a) + ax * dot(ax, p) * (1.0 - cos(a)); }
void main() {
  vec3 dir = normalize(aC);
  vec3 ax = normalize(cross(dir, vec3(0.0, 1.0, 0.3)) + 0.001);
  float ang = uF * (0.8 + aR * 2.6) + sin(uTime * 0.8 + aR * 6.0) * 0.05 * uF;
  vec3 p = rot(position - aC, ax, ang);
  vec3 n = rot(dir, ax, ang);
  vec3 pos = aC + p + dir * uF * (0.35 + aR * 1.5);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vN = normalize(normalMatrix * n); vV = -mv.xyz; vP = pos;
  gl_Position = projectionMatrix * mv;
}`;

export const SHARD_FS = `
uniform float uTime, uErr, uGlow, uSpeed, uF;
varying vec3 vN, vV, vP;
${SHADE}
void main() { gl_FragColor = vec4(orbShade(normalize(vN), normalize(vV), vP, uTime, uSpeed, uGlow, uErr), smoothstep(0.01, 0.12, uF) * 0.96); }`;

const DUST_VS = `
uniform float uTime, uDust, uPx;
attribute float aA, aS, aRad, aH, aK;
varying float vK;
void main() {
  float a = aA + uTime * aS;
  vec3 p = vec3(cos(a) * aRad, aH + sin(uTime * 0.9 + aA * 3.0) * 0.12, sin(a) * aRad * 0.8);
  float t = 0.45; p = vec3(p.x, p.y * cos(t) - p.z * sin(t), p.y * sin(t) + p.z * cos(t));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vK = aK; gl_PointSize = uPx * (0.7 + aK * 0.7) * uDust / -mv.z * 5.0;
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FS = `
varying float vK;
void main() {
  float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
  vec3 c = mix(vec3(0.26, 0.26, 1.0), vec3(0.12, 0.84, 0.0), step(0.5, vK));
  gl_FragColor = vec4(c, smoothstep(0.5, 0.15, d) * 0.9);
}`;

/**
 * Renderer transparente de un canvas, con el tamaño que declaran sus atributos `width`/`height`.
 *
 * @param canvas lienzo donde dibujar.
 * @returns el renderer (el llamante lo libera con `dispose()`).
 * @throws Error si el navegador no ofrece WebGL.
 */
export function makeRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  renderer.setPixelRatio(1);
  renderer.setSize(canvas.width, canvas.height, false);
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

/**
 * Geometría de esquirlas: un icosaedro plano con el centroide y un azar por cara.
 *
 * @returns geometría con los atributos `aC` (centroide) y `aR` (azar).
 */
export function shardGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.97, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const faces = pos.count / 3;
  const centers = new Float32Array(pos.count * 3);
  const random = new Float32Array(pos.count);
  for (let f = 0; f < faces; f++) {
    const cx = (pos.getX(f * 3) + pos.getX(f * 3 + 1) + pos.getX(f * 3 + 2)) / 3;
    const cy = (pos.getY(f * 3) + pos.getY(f * 3 + 1) + pos.getY(f * 3 + 2)) / 3;
    const cz = (pos.getZ(f * 3) + pos.getZ(f * 3 + 1) + pos.getZ(f * 3 + 2)) / 3;
    const rnd = Math.random();
    for (let v = 0; v < 3; v++) {
      centers.set([cx, cy, cz], (f * 3 + v) * 3);
      random[f * 3 + v] = rnd;
    }
  }
  g.setAttribute('aC', new THREE.BufferAttribute(centers, 3));
  g.setAttribute('aR', new THREE.BufferAttribute(random, 1));
  return g;
}

/**
 * Nube orbital: puntos azules y lima que giran alrededor del orbe.
 *
 * @param count cantidad de puntos.
 * @returns los puntos con su material de sombreador (uniformes `uTime`, `uDust`, `uPx`).
 */
export function dustPoints(count: number): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.BufferGeometry();
  const angle = new Float32Array(count);
  const speed = new Float32Array(count);
  const radius = new Float32Array(count);
  const height = new Float32Array(count);
  const kind = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    angle[i] = Math.random() * 6.283;
    speed[i] = (0.25 + Math.random() * 0.6) * (Math.random() < 0.5 ? -1 : 1);
    radius[i] = 1.5 + Math.random() * 0.9;
    height[i] = (Math.random() - 0.5) * 1.5;
    kind[i] = Math.random();
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aA', new THREE.BufferAttribute(angle, 1));
  g.setAttribute('aS', new THREE.BufferAttribute(speed, 1));
  g.setAttribute('aRad', new THREE.BufferAttribute(radius, 1));
  g.setAttribute('aH', new THREE.BufferAttribute(height, 1));
  g.setAttribute('aK', new THREE.BufferAttribute(kind, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: DUST_VS,
    fragmentShader: DUST_FS,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uDust: { value: 1 }, uPx: { value: 1 } },
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  return points;
}

/** Los tres anillos del orbe y su grupo. */
export interface RingSet {
  grp: THREE.Group;
  blue: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  lime: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  ask: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
}

/**
 * Anillos orbitales del orbe: dos finos (azul y lima) y uno de «pregunta» que se expande.
 *
 * @returns el grupo y cada anillo.
 */
export function ringSet(): RingSet {
  const grp = new THREE.Group();
  const make = (radius: number, tube: number, color: number, tilt: readonly [number, number, number]) => {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tube, 10, 120),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    mesh.rotation.set(tilt[0], tilt[1], tilt[2]);
    grp.add(mesh);
    return mesh;
  };
  return {
    grp,
    blue: make(1.5, 0.013, BLUE, [1.25, 0.2, 0]),
    lime: make(1.78, 0.011, LIME, [0.5, 0.9, 0.4]),
    ask: make(1.2, 0.02, LIME, [Math.PI / 2, 0, 0]),
  };
}
