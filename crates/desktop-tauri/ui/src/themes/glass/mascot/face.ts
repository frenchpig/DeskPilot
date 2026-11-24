/**
 * Cara del Thinking Orb: un plano con ojos, cejas, boca y mejillas dibujados como campos de distancia (sin texturas).
 * `uKind` elige la variante: 0 orbe (ojos ovalados), 1 prisma (ojos de rombo), 2 lente (un ojo grande con iris).
 */

export const FACE_VS = `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const FACE_FS = `
uniform float uTime, uBlink, uLid, uSize, uHappy, uOpen, uBrow, uJoy, uErr, uKind, uAlpha;
uniform vec2 uLook;
uniform vec3 uInk;
varying vec2 vP;
#define INK uInk
float sdEll(vec2 p, vec2 r) { float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float cov(float d) { return 1.0 - smoothstep(-0.008, 0.008, d); }
vec4 over(vec4 base, vec3 c, float a) { float o = a + base.a * (1.0 - a); return vec4((c * a + base.rgb * base.a * (1.0 - a)) / max(o, 1e-4), o); }

vec4 eye(vec4 col, vec2 p, float side) {
  vec2 ec = vec2(side * 0.34, 0.07) + uLook * vec2(0.055, 0.04);
  vec2 q = p - ec;
  vec2 r = vec2(0.112, 0.15) * uSize;
  float bl = max(1.0 - uBlink, 0.06);
  vec2 rr = vec2(r.x, r.y * bl);
  float d = uKind > 0.5 ? (abs(q.x) / rr.x + abs(q.y) / rr.y - 1.0) * min(rr.x, rr.y) * 0.72 : sdEll(q, rr);
  float lidY = rr.y * (1.0 - 2.0 * uLid);
  d = max(d, q.y - lidY + (uBrow < 0.0 ? side * q.x * uBrow * 0.5 : 0.0));
  float dj = max(d, -sdEll(q - vec2(0.0, -rr.y * 0.95), rr * vec2(1.22, 1.1)));
  d = mix(d, dj, uJoy);
  col = over(col, INK, cov(d) * (1.0 - uErr));
  vec2 hp = q - vec2(-0.034, 0.05) * uSize - uLook * 0.02;
  col = over(col, vec3(1.0), cov(length(hp) - 0.027) * cov(d + 0.01) * (1.0 - uErr) * (1.0 - uJoy));
  col = over(col, vec3(0.85, 0.85, 1.0), cov(length(q - vec2(0.04, -0.05) * uSize) - 0.013) * cov(d + 0.01) * (1.0 - uErr) * (1.0 - uJoy));
  vec2 x = q;
  float dx = min(seg(x, vec2(-0.085), vec2(0.085)), seg(x, vec2(-0.085, 0.085), vec2(0.085, -0.085))) - 0.017;
  col = over(col, INK, cov(dx) * uErr);
  float a = clamp(abs(uBrow) * 1.4, 0.0, 1.0);
  float yb = 0.215 * uSize + uBrow * 0.06;
  vec2 outerP = ec + vec2(side * 0.1, yb - 0.01);
  vec2 innerP = ec + vec2(-side * 0.1, yb + uBrow * 0.045);
  col = over(col, INK, cov(seg(p, outerP, innerP) - 0.016) * a * 0.9);
  return col;
}

vec4 lensEye(vec4 col, vec2 p) {
  vec2 ec = vec2(0.0, 0.05) + uLook * vec2(0.03, 0.025);
  vec2 q = p - ec;
  float bl = max(1.0 - uBlink, 0.06);
  vec2 rr = vec2(0.36, 0.285 * uSize * bl);
  float d = sdEll(q, rr);
  d = max(d, q.y - rr.y * (1.0 - 2.0 * uLid));
  float dj = max(d, -sdEll(q - vec2(0.0, -rr.y * 0.9), rr * vec2(1.2, 1.1)));
  d = mix(d, dj, uJoy);
  col = over(col, vec3(0.97, 0.97, 1.0), cov(d));
  vec2 iq = q - uLook * vec2(0.115, 0.085);
  float ir = length(iq);
  float iris = cov(ir - 0.178) * cov(d + 0.004);
  vec3 ic = mix(vec3(0.43, 0.43, 1.0), vec3(0.15, 0.15, 0.78), smoothstep(0.02, 0.16, ir));
  ic = mix(ic, vec3(0.23, 1.0, 0.0), smoothstep(0.145, 0.175, ir));
  col = over(col, ic, iris * (1.0 - uJoy));
  float pup = cov(ir - (0.07 + (uSize - 1.0) * 0.12)) * cov(d + 0.004);
  float sp = fract(ir * 13.0 - atan(iq.y, iq.x) / 6.2832 + uTime * 1.6);
  float spiral = cov(abs(sp - 0.5) - 0.2) * step(ir, 0.17);
  col = over(col, INK, pup * (1.0 - uErr) * (1.0 - uJoy));
  col = over(col, INK, spiral * cov(d + 0.004) * uErr);
  col = over(col, vec3(1.0), cov(length(iq - vec2(-0.05, 0.06)) - 0.03) * cov(d + 0.004) * (1.0 - uErr) * (1.0 - uJoy));
  float a = clamp(abs(uBrow) * 1.4, 0.0, 1.0);
  col = over(col, INK, cov(seg(p, vec2(-0.17, 0.375 * uSize + uBrow * 0.07 - uBrow * 0.02), vec2(0.17, 0.375 * uSize + uBrow * 0.07 + (uBrow > 0.0 ? 0.0 : uBrow * 0.04))) - 0.016) * a * 0.9);
  return col;
}

void main() {
  vec2 p = vP;
  vec4 col = vec4(0.0);
  float my = uKind > 1.5 ? -0.42 : -0.3;
  float cheekA = 0.22 + uJoy * 0.4;
  vec3 cheek = mix(vec3(0.72, 1.0, 0.55), vec3(1.0, 0.55, 0.5), uErr);
  col = over(col, cheek, cov(sdEll(p - vec2(-0.5, my + 0.12), vec2(0.075, 0.045))) * cheekA * (uKind > 1.5 ? 0.0 : 1.0));
  col = over(col, cheek, cov(sdEll(p - vec2(0.5, my + 0.12), vec2(0.075, 0.045))) * cheekA * (uKind > 1.5 ? 0.0 : 1.0));
  if (uKind > 1.5) col = lensEye(col, p);
  else { col = eye(col, p, -1.0); col = eye(col, p, 1.0); }
  float w = 0.14 + max(uHappy, 0.0) * 0.035;
  float t = clamp(p.x / w, -1.0, 1.0);
  float cy = my - uHappy * 0.075 * (1.0 - t * t) + sin(p.x * 40.0 + uTime * 11.0) * 0.012 * uErr;
  float dl = max(abs(p.y - cy) - 0.014, abs(p.x) - w);
  col = over(col, INK, cov(dl) * (1.0 - smoothstep(0.2, 0.5, uOpen)));
  vec2 mq = p - vec2(0.0, my - 0.012 - uHappy * 0.02);
  vec2 mr = vec2(0.055 + uOpen * 0.03, 0.012 + uOpen * 0.07);
  float dm = sdEll(mq, mr);
  col = over(col, vec3(0.05, 0.03, 0.22), cov(dm) * smoothstep(0.05, 0.3, uOpen));
  col = over(col, vec3(0.62, 0.92, 0.42), cov(sdEll(mq - vec2(0.0, -mr.y * 0.55), vec2(mr.x * 0.6, mr.y * 0.45))) * cov(dm + 0.008) * smoothstep(0.3, 0.7, uOpen));
  gl_FragColor = vec4(col.rgb, col.a * uAlpha);
}`;
