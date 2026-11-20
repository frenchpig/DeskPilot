/* Mercurio de la piel Goo: un único WebGLRenderer de three.js con un shader de metaballs (campo de soporte finito) que se copia a lienzos 2D. Así el fondo, las mascotas y las escenas comparten un solo contexto GL. */
import { WebGLRenderer, Scene, OrthographicCamera, PlaneGeometry, ShaderMaterial, Mesh, Vector2, Vector3, NoBlending } from 'three';

const MAX = 32;
const GL_W = 1120, GL_H = 900;

const VERT = 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }';

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform vec3 uB[${MAX}];
uniform int uN;
uniform float uOx;
uniform float uDim;
uniform float uTime;
uniform vec2 uLens;
uniform vec3 uTone;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

/* Estudio falso: cielo frío, horizonte duro, suelo oscuro y dos cajas de luz. */
vec3 env(vec3 r){
  float up = smoothstep(-0.06, 0.2, r.y);
  vec3 floorC = mix(vec3(0.012, 0.014, 0.022), vec3(0.05, 0.06, 0.085), smoothstep(-1.0, -0.1, r.y));
  vec3 sky = mix(vec3(0.42, 0.5, 0.62), vec3(0.92, 0.96, 1.0), smoothstep(0.0, 0.9, r.y));
  vec3 c = mix(floorC, sky, up);
  c += vec3(0.55, 0.78, 0.9) * exp(-pow((r.y - 0.04) * 22.0, 2.0)) * 0.55;
  vec2 q = r.xy - vec2(-0.38, 0.52);
  c += vec3(1.7) * smoothstep(0.3, 0.22, abs(q.x)) * smoothstep(0.2, 0.13, abs(q.y));
  vec2 s = r.xy - vec2(0.62, 0.05);
  c += vec3(0.55, 0.7, 0.85) * smoothstep(0.07, 0.03, abs(s.x)) * smoothstep(0.55, 0.4, abs(s.y));
  return c;
}

void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float f = 0.0, fr = 0.0; vec2 g = vec2(0.0);
  for (int i = 0; i < ${MAX}; i++){
    if (i >= uN) break;
    vec3 b = uB[i];
    float R = b.z * 2.0;
    vec2 d = p - b.xy; float q = dot(d, d) / (R * R);
    if (q >= 1.0) continue;
    float m = 1.0 - q, w = m * m * m;
    f += w; fr += w * b.z; g += (-6.0 * m * m / (R * R)) * d;
  }
  const float T = 0.4219;
  float sd = (f - T) / max(length(g), 1e-4);
  float a = clamp(sd + 0.5, 0.0, 1.0);
  if (a <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float z = sqrt(max(f - T, 1e-5));
  float rEff = fr / max(f, 1e-4);
  vec2 gz = g / (2.0 * z) * (1.15 * rEff);
  vec3 n = normalize(vec3(-gz.x, gz.y, 1.0));
  vec3 rf = vec3(2.0 * n.z * n.x, 2.0 * n.z * n.y, 2.0 * n.z * n.z - 1.0);
  vec3 col = env(rf) * 0.92;
  vec3 lv = normalize(vec3((uLens - p) / uRes.y * 2.2, 0.75));
  col += uTone * pow(max(dot(rf, lv), 0.0), 64.0) * 1.7;
  float fres = pow(1.0 - n.z, 2.4);
  col = mix(col, col * 0.55 + uTone * 0.9, fres * 0.55);
  col += uTone * 0.05;
  vec3 rust = vec3(0.16, 0.115, 0.1) * (0.55 + 0.9 * vnoise(p * 0.22 + 3.0)) + vec3(0.07, 0.04, 0.025) * vnoise(p * 0.32);
  rust *= 0.55 + 0.6 * max(dot(n, normalize(vec3(-0.4, 0.55, 0.7))), 0.0);
  rust += uTone * pow(max(dot(rf, lv), 0.0), 10.0) * 0.12;
  col = mix(col, rust, uOx);
  col *= uDim;
  gl_FragColor = vec4(col * a, a);
}`;

/** Lienzo GL compartido; null si WebGL no está disponible. */
let gl = null;
function boot() {
  if (gl !== null) return gl;
  try {
    const renderer = new WebGLRenderer({ alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    renderer.setPixelRatio(1); renderer.setSize(GL_W, GL_H, false); renderer.setClearColor(0x000000, 0);
    renderer.setScissorTest(true);
    const uniforms = {
      uRes: { value: new Vector2(1, 1) }, uB: { value: Array.from({ length: MAX }, () => new Vector3()) }, uN: { value: 0 },
      uOx: { value: 0 }, uDim: { value: 1 }, uTime: { value: 0 }, uLens: { value: new Vector2(0, 0) }, uTone: { value: new Vector3(0.35, 0.86, 0.92) },
    };
    const mat = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, blending: NoBlending, depthTest: false, depthWrite: false });
    const scene = new Scene(); scene.add(new Mesh(new PlaneGeometry(2, 2), mat));
    gl = { renderer, uniforms, scene, camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  } catch { gl = false; }
  return gl;
}

/** Tonos de la luz de lente por estado de ánimo (RGB lineal aproximado). */
export const TONE = { running: [0.3, 0.86, 0.94], waiting: [1.0, 0.72, 0.24], idle: [0.4, 0.72, 0.9], error: [1.0, 0.45, 0.38], ok: [0.36, 0.86, 0.56] };

/**
 * Dibuja `blobs` como mercurio en el lienzo 2D `ctx` (sin borrarlo antes).
 * @param {CanvasRenderingContext2D} ctx Destino.
 * @param {{x:number,y:number,r:number}[]} blobs Esferas en píxeles de dibujo (origen arriba a la izquierda).
 * @param {{w:number,h:number,ox?:number,dim?:number,lens?:number[],tone?:number[],t?:number}} o Tamaño en píxeles de dibujo y ajustes.
 * @returns {boolean} false si no hay WebGL (se pinta un respaldo plano).
 */
export function drawMercury(ctx, blobs, o) {
  const G = boot(), w = Math.min(o.w, GL_W), h = Math.min(o.h, GL_H), n = Math.min(blobs.length, MAX);
  if (!G) { for (let i = 0; i < n; i++) { const b = blobs[i]; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fillStyle = '#9db4c6'; ctx.fill(); } return false; }
  const u = G.uniforms;
  u.uRes.value.set(w, h); u.uN.value = n; u.uOx.value = o.ox ?? 0; u.uDim.value = o.dim ?? 1; u.uTime.value = o.t ?? 0;
  u.uLens.value.set(...(o.lens ?? [w * 0.3, -h * 0.2])); u.uTone.value.set(...(o.tone ?? TONE.running));
  for (let i = 0; i < n; i++) u.uB.value[i].set(blobs[i].x, blobs[i].y, blobs[i].r);
  G.renderer.setViewport(0, 0, w, h); G.renderer.setScissor(0, 0, w, h); G.renderer.clear();
  G.renderer.render(G.scene, G.camera);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(G.renderer.domElement, 0, GL_H - h, w, h, 0, 0, w, h);
  ctx.restore();
  return true;
}

/** Tamaño de dibujo de un lienzo con densidad limitada para caber en el lienzo GL. */
export function fitCanvas(cv, cssW, cssH, maxDpr = 1.5) {
  const s = Math.max(0.5, Math.min(devicePixelRatio || 1, maxDpr, GL_W / cssW, GL_H / cssH));
  cv.width = Math.round(cssW * s); cv.height = Math.round(cssH * s);
  return s;
}
