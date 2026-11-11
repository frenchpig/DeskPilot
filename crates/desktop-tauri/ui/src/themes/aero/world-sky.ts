/**
 * Cielo y laguna del Mundo Frutiger Aero.
 * Cúpula con degradado y sol con halo, y un lago turquesa con cáusticas, destellos y espuma que se funde con la bruma.
 * Todo por shader: sin texturas ni assets, un plano y una esfera.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;
type Own = <T extends { dispose(): void }>(o: T) => T;

/** Colores del cielo y la laguna (hex). `horizon` debe coincidir con `pal.clear` para que la niebla no deje costura. */
export interface AeroSkyTones {
  zenith: number;
  horizon: number;
  sun: number;
  deep: number;
  shallow: number;
}

export const AERO_SKY: AeroSkyTones = {
  zenith: 0x2f8be0,
  horizon: 0xcdeefb,
  sun: 0xfff3c4,
  deep: 0x1aa6d8,
  shallow: 0x86f0e2,
};

export interface AeroSky {
  /**
   * Avanza la animación del agua y respira el halo del sol.
   *
   * @param dt segundos desde el frame anterior.
   * @param t reloj del mundo en segundos.
   * @param calm `prefers-reduced-motion`: agua quieta.
   * @param alert la torre activa falló: la laguna vira a coral.
   */
  frame(dt: number, t: number, calm: boolean, alert: boolean): void;
}

const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
}`;

const DOME_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uPulse;
varying vec3 vDir;
void main() {
  float h = clamp(vDir.y, -0.2, 1.0);
  float k = smoothstep(-0.05, 0.75, h);
  vec3 col = mix(uHorizon, uZenith, pow(k, 0.7));
  float s = max(dot(normalize(vDir), uSunDir), 0.0);
  col += uSun * (pow(s, 600.0) * 1.6 + pow(s, 40.0) * 0.38 * uPulse + pow(s, 6.0) * 0.14);
  gl_FragColor = vec4(col, 1.0);
}`;

const LAGOON_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const LAGOON_FRAG = /* glsl */ `
uniform float uTime;
uniform float uAlert;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uHaze;
uniform vec3 uSun;
uniform vec3 uCam;
varying vec3 vWorld;

float ripple(vec2 p, float t) {
  float a = sin(p.x * 1.7 + t * 0.9) + sin(p.y * 2.1 - t * 0.7) + sin((p.x + p.y) * 1.3 + t * 0.5);
  float b = sin(p.x * 3.9 - t * 1.3) * sin(p.y * 3.3 + t * 1.1);
  return a * 0.33 + b * 0.5;
}

// Cáusticas por deformación iterada de la fase: red fina de hilos de luz que teselan sin costuras.
float caustic(vec2 uv, float t) {
  vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
  vec2 i = p;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / 0.005), p.y / (cos(i.y + tt) / 0.005)));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.0);
}

void main() {
  vec2 p = vWorld.xz;
  float r = ripple(p, uTime);
  float c = clamp(caustic(p * 0.07, uTime * 0.35), 0.0, 1.0);
  float depth = smoothstep(0.0, 1.0, 0.5 + 0.5 * sin(p.x * 0.07) * cos(p.y * 0.06));
  vec3 col = mix(uShallow, uDeep, depth * 0.7);
  col = mix(col, vec3(1.0, 0.42, 0.5), uAlert * 0.5);
  col += uSun * c * 0.5;
  vec3 view = normalize(uCam - vWorld);
  float fres = pow(1.0 - max(view.y, 0.0), 3.0);
  col = mix(col, uHaze, clamp(fres * 0.85, 0.0, 0.9));
  // Destellos del sol sobre las crestas.
  float glint = smoothstep(0.82, 1.0, r) * (0.5 + 0.5 * sin(p.x * 9.0 + uTime * 3.0));
  col += uSun * glint * 0.55;
  float dist = length(vWorld.xz - uCam.xz);
  col = mix(col, uHaze, smoothstep(14.0, 46.0, dist));
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * Crea la cúpula de cielo y el plano de laguna.
 *
 * @param parent grupo al que se añaden (la cúpula sigue a la cámara vía `follow`).
 * @param own registra recursos para liberarlos con la escena.
 * @param camera cámara del mundo: el shader del agua la usa para fresnel y bruma.
 * @returns control de animación.
 */
export function createAeroSky(THREE: Three, parent: ThreeNs.Object3D, own: Own, camera: ThreeNs.Camera, tones: AeroSkyTones = AERO_SKY): AeroSky {
  const sunDir = new THREE.Vector3(0.45, 0.38, -0.8).normalize();
  const domeMat = own(new THREE.ShaderMaterial({
    vertexShader: DOME_VERT,
    fragmentShader: DOME_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(tones.zenith) },
      uHorizon: { value: new THREE.Color(tones.horizon) },
      uSun: { value: new THREE.Color(tones.sun) },
      uSunDir: { value: sunDir },
      uPulse: { value: 1 },
    },
  }));
  const dome = new THREE.Mesh(own(new THREE.SphereGeometry(70, 32, 16)), domeMat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  parent.add(dome);

  const lagoonMat = own(new THREE.ShaderMaterial({
    vertexShader: LAGOON_VERT,
    fragmentShader: LAGOON_FRAG,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uAlert: { value: 0 },
      uDeep: { value: new THREE.Color(tones.deep) },
      uShallow: { value: new THREE.Color(tones.shallow) },
      uHaze: { value: new THREE.Color(tones.horizon) },
      uSun: { value: new THREE.Color(tones.sun) },
      uCam: { value: camera.position },
    },
  }));
  const lagoon = new THREE.Mesh(own(new THREE.PlaneGeometry(160, 160)), lagoonMat);
  lagoon.rotation.x = -Math.PI / 2;
  lagoon.position.y = -0.02;
  parent.add(lagoon);

  return {
    frame(dt, t, calm, alert) {
      domeMat.uniforms.uPulse.value = calm ? 1 : 0.85 + 0.15 * Math.sin(t * 0.4);
      lagoonMat.uniforms.uTime.value = calm ? 0 : t;
      const alertU = lagoonMat.uniforms.uAlert;
      alertU.value += ((alert ? 1 : 0) - alertU.value) * (1 - Math.exp(-dt * 3));
      dome.position.copy(camera.position);
    },
  };
}
