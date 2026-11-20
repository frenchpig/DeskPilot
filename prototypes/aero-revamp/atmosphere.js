/* Atmósfera Aero (three.js): cielo vivo con aurora tipo Longhorn, rayos de luz y cáusticas de agua. */
import * as THREE from 'three';
import { calm } from './motion.config.js';

const SKY_FRAG = `
precision highp float;
uniform float uT; uniform vec2 uRes; uniform vec2 uM; varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= .5; } return s; }
float caustic(vec2 uv, float t){
  vec2 p = mod(uv * 6.2831853, 6.2831853) - 250.; vec2 i = p; float c = 1., k = .005;
  for (int n = 0; n < 4; n++) { float tt = t * (1. - 3.5 / float(n + 1)); i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1. / length(vec2(p.x / (sin(i.x + tt) / k), p.y / (cos(i.y + tt) / k))); }
  c /= 4.; c = 1.17 - pow(c, 1.4); return pow(abs(c), 8.); }
void main(){
  vec2 uv = vUv; float asp = uRes.x / uRes.y; float t = uT;
  vec3 top = vec3(.22, .56, .92), mid = vec3(.55, .82, .98), low = vec3(.84, .96, .86);
  vec3 col = mix(mix(low, mid, smoothstep(.0, .45, uv.y)), top, smoothstep(.45, 1., uv.y));
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    float y = .56 + .1 * fk + .1 * sin(uv.x * 3.1 + t * .22 + fk * 1.7) + .07 * (fbm(vec2(uv.x * 2.2 + t * .05, fk * 3.)) - .5);
    float band = exp(-pow((uv.y - y) * (6. + fk), 2.));
    vec3 hue = mix(vec3(.35, 1., .75), vec3(.55, .9, 1.), fract(fk * .37 + .2 * sin(t * .1 + fk)));
    col += hue * band * (.28 - fk * .03);
  }
  float rays = pow(fbm(vec2(uv.x * 9. + sin(t * .08) * 2., uv.y * .7 - t * .03)), 3.) * smoothstep(.2, 1., uv.y);
  col += vec3(.9, 1., 1.) * rays * .5;
  float sunG = exp(-length((uv - vec2(.12 + uM.x * .03, .98)) * vec2(asp, 1.)) * 2.2);
  col += vec3(1., .98, .86) * sunG * .45;
  float lower = smoothstep(.75, .0, uv.y);
  col += vec3(.75, 1., 1.) * caustic(uv * vec2(asp, 1.) * .7 + uM * .02, t * .5) * (.1 + .38 * lower);
  gl_FragColor = vec4(col, 1.);
}`;

/**
 * Crea el cielo (canvas de fondo) y lo anima a media resolución y 24 fps.
 * @param {{sky: HTMLCanvasElement}} cv Lienzo ya presente en el DOM.
 * @returns {{resize: () => void}} Control mínimo; el bucle se gestiona solo.
 */
export function createAtmosphere({ sky }) {
  const SCALE = 0.5;
  const rs = new THREE.WebGLRenderer({ canvas: sky, antialias: false, alpha: false });
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const skyScene = new THREE.Scene();
  const skyMat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: SKY_FRAG, uniforms: { uT: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uM: { value: new THREE.Vector2() } }, depthTest: false });
  skyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat));

  const mouse = { nx: 0, ny: 0 };
  addEventListener('pointermove', (e) => { mouse.nx = e.clientX / innerWidth - 0.5; mouse.ny = e.clientY / innerHeight - 0.5; });

  function drawFrame(t) {
    skyMat.uniforms.uT.value = t; skyMat.uniforms.uM.value.set(mouse.nx, -mouse.ny);
    rs.render(skyScene, cam);
  }

  function resize() {
    rs.setPixelRatio(1); rs.setSize(Math.ceil(innerWidth * SCALE), Math.ceil(innerHeight * SCALE), false);
    skyMat.uniforms.uRes.value.set(innerWidth, innerHeight);
  }
  addEventListener('resize', () => { resize(); drawFrame(0); });

  resize();
  let last = performance.now(), acc = 0, T = 0;
  const loop = (now) => {
    requestAnimationFrame(loop);
    const lvl = document.body.dataset.motion;
    if (document.hidden || lvl === 'none' || calm()) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt;
    if (acc < 1 / 24) return;
    T += acc * (lvl === 'subtle' ? 0.45 : 1); acc = 0;
    drawFrame(T);
  };
  drawFrame(4.2);
  requestAnimationFrame(loop);
  return { resize };
}
