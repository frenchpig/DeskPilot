import { el } from './chest.ts';
import { MOTION } from './motion.config.ts';

/** Clase del telón de arranque; su aspecto vive en `effects.css`. */
export const BOOT_CLASS = 'fx-ux-boot';
/** Líneas de la consola de arranque (el texto del prototipo). */
export const BOOT_LINES: readonly string[] = [
  'IRIX Release 6.5 IP27 indigo2',
  'Copyright 1987-2003 Silicon Graphics, Inc.',
  'Mounting /usr/people/sesiones … ok',
  'Starting 4Dwm window manager … ok',
  'Starting fsn (File System Navigator) … ok',
  'Loading Toolchest … ok',
  'Indigo Magic Desktop ready.',
];

/** El arranque solo se enseña una vez por carga de página: cambiar de piel y volver no lo repite. */
let shown = false;

/**
 * Indica si procede enseñar el arranque de consola: solo con movimiento completo, sin preferencia de movimiento reducido,
 * fuera de automatización y una vez por carga.
 *
 * @param motion nivel de movimiento efectivo.
 * @param reduced `true` si el sistema pide movimiento reducido.
 * @param automated `true` si la página la controla un navegador automatizado.
 * @returns `true` si debe mostrarse.
 */
export function shouldBoot(motion: string, reduced: boolean, automated: boolean): boolean {
  return !shown && motion === 'full' && !reduced && !automated;
}

/** Control del arranque en curso. */
export interface Boot {
  /** Cierra el telón ya mismo (idempotente) y avisa a `onDone`. */
  skip(): void;
  /** Quita todo sin avisar (para el apagado de la piel). */
  stop(): void;
}

/**
 * Enseña el arranque de la consola IRIX: líneas de log que aparecen una a una, el título y una barra de carga que crece con
 * `scaleX`. Cualquier tecla o clic lo salta; al terminar el telón se desvanece (opacity) y se retira. El telón es una capa
 * `fixed` aparte y va oculto a los lectores de pantalla (`aria-hidden`: es decorativo).
 *
 * @param onDone se llama una sola vez cuando el telón termina de retirarse (tras `skip` o por fin natural).
 * @returns control del arranque.
 */
export function startBoot(onDone: () => void): Boot {
  shown = true;
  const veil = el('div', BOOT_CLASS);
  veil.setAttribute('aria-hidden', 'true');
  const log = el('pre', 'fx-ux-boot__log');
  const bar = el('span', 'fx-ux-boot__bar');
  const fill = el('i', '');
  bar.append(fill);
  const card = el('div', 'fx-ux-boot__card');
  card.append(
    el('b', 'fx-ux-boot__title', 'Indigo Magic Desktop'),
    el('span', 'fx-ux-boot__sub', 'IRIX 6.5 · DeskPilot · cargando entorno…'),
    log,
    bar,
    el('span', 'fx-ux-boot__skip', 'cualquier tecla: saltar'),
  );
  veil.append(card);
  document.body.append(veil);

  let finished = false;
  let lines = 0;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  const cleanup = (): void => {
    timers.forEach((t) => window.clearTimeout(t));
    timers.clear();
    window.clearInterval(typing);
    document.removeEventListener('keydown', skip);
    veil.removeEventListener('click', skip);
    veil.remove();
  };
  function skip(): void {
    if (finished) return;
    finished = true;
    window.clearInterval(typing);
    document.removeEventListener('keydown', skip);
    const done = (): void => {
      cleanup();
      onDone();
    };
    if (typeof veil.animate !== 'function') return done();
    veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOTION.boot.fade, easing: 'ease-out', fill: 'forwards' }).addEventListener('finish', done);
  }

  const typing = window.setInterval(() => {
    lines += 1;
    log.textContent = BOOT_LINES.slice(0, lines).join('\n');
    if (lines >= BOOT_LINES.length) window.clearInterval(typing);
  }, MOTION.boot.lines * 3);
  if (typeof fill.animate === 'function') fill.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: MOTION.boot.bar, easing: 'ease-out', fill: 'forwards' });
  later(skip, MOTION.boot.bar + MOTION.boot.hold);
  document.addEventListener('keydown', skip);
  veil.addEventListener('click', skip);

  return { skip, stop: cleanup };
}
