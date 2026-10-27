/**
 * Muelles físicos compilados a `linear()` de CSS.
 *
 * Se ejecuta en tiempo de build (plugin de Vite) y en tests; el runtime solo
 * ve cadenas CSS, sin simulación en el hilo principal.
 */

export interface SpringConfig {
  /** Rigidez (N/m). */
  stiffness: number;
  /** Amortiguación (N·s/m). */
  damping: number;
  /** Masa (kg). */
  mass: number;
}

export interface CompiledSpring {
  /** Valor de `animation-timing-function` / `transition-timing-function`. */
  easing: string;
  /** Duración total en milisegundos hasta que el muelle se asienta. */
  durationMs: number;
  /** Sobreimpulso máximo sobre 1 (0 = sin rebote). */
  overshoot: number;
}

const SETTLE_EPSILON = 0.002;
const MAX_SECONDS = 2.5;
const SIM_STEP = 1 / 240;
const MAX_POINTS = 48;

/**
 * Posición normalizada (0 → 1) de un oscilador amortiguado con velocidad inicial 0.
 *
 * @param cfg parámetros del muelle.
 * @param t segundos desde el inicio.
 * @returns posición; puede superar 1 si el muelle es subamortiguado.
 */
export function springPosition(cfg: SpringConfig, t: number): number {
  const { stiffness: k, damping: c, mass: m } = cfg;
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  }
  if (zeta === 1) return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
  const s = w0 * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * w0 + s;
  const r2 = -zeta * w0 - s;
  return 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
}

/**
 * Tiempo en el que el muelle queda dentro de la tolerancia de reposo.
 *
 * @param cfg parámetros del muelle.
 * @returns segundos, acotado a 2,5 s.
 * @throws Error si algún parámetro no es positivo y finito.
 */
export function settleTime(cfg: SpringConfig): number {
  assertValid(cfg);
  let lastOutside = 0;
  for (let t = 0; t <= MAX_SECONDS; t += SIM_STEP) {
    if (Math.abs(springPosition(cfg, t) - 1) > SETTLE_EPSILON) lastOutside = t;
  }
  return Math.min(lastOutside + SIM_STEP, MAX_SECONDS);
}

function assertValid(cfg: SpringConfig): void {
  for (const [key, value] of Object.entries(cfg)) {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`spring.${key} inválido: ${value}`);
  }
}

/**
 * Compila un muelle a una función `linear()` con pocos puntos.
 *
 * @param cfg parámetros del muelle.
 * @returns easing CSS, duración y sobreimpulso.
 * @throws Error si los parámetros no son válidos.
 */
export function compileSpring(cfg: SpringConfig): CompiledSpring {
  const total = settleTime(cfg);
  const points = Math.min(MAX_POINTS, Math.max(12, Math.round(total * 60)));
  const samples: number[] = [];
  let overshoot = 0;
  for (let i = 0; i <= points; i++) {
    const v = i === points ? 1 : springPosition(cfg, (i / points) * total);
    overshoot = Math.max(overshoot, v - 1);
    samples.push(Math.round(v * 1000) / 1000);
  }
  return {
    easing: `linear(${samples.join(', ')})`,
    durationMs: Math.round(total * 1000),
    overshoot: Math.max(0, Math.round(overshoot * 1000) / 1000),
  };
}

/** Muelles con nombre que usan las pieles. */
export const SPRINGS: Record<string, SpringConfig> = {
  /** Glass: asienta sin rebote. */
  soft: { stiffness: 260, damping: 30, mass: 1 },
  /** Aero: pasa de largo y vuelve, con un rebote perceptible. */
  bounce: { stiffness: 320, damping: 17, mass: 1 },
};

/**
 * Genera el CSS de variables `--spring-*` para todos los muelles registrados.
 *
 * @param springs mapa nombre → configuración.
 * @returns hoja de estilos con `:root { --spring-<nombre>: linear(...) }`.
 */
export function springsCss(springs: Record<string, SpringConfig> = SPRINGS): string {
  const lines = Object.entries(springs).flatMap(([name, cfg]) => {
    const c = compileSpring(cfg);
    return [`  --spring-${name}: ${c.easing};`, `  --spring-${name}-ms: ${c.durationMs};`];
  });
  return `@layer tokens {\n:root {\n${lines.join('\n')}\n}\n}\n`;
}
