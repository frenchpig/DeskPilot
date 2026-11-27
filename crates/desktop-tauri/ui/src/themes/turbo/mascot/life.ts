/**
 * Vida de las mascotas de Turbo Azul (port de `mascots.js`): parpadeo, mirada que sigue al puntero y reacción al tocarlas.
 * Todo va a saltos de casilla (4 unidades) y solo mueve `translate` del grupo `gaze` o conmuta atributos que `mascot.css`
 * traduce en partes visibles; nada de lo que se pinta cambia de layout. Cada instancia limpia sus temporizadores y escuchas.
 */
import { MOTION as M } from '../motion.config.ts';

const MOTION = M.mascot;

/** Lado de una casilla del sprite en unidades del `viewBox`: la mirada se mueve de casilla en casilla. */
const CELL = 4;

/**
 * Pausa aleatoria entre dos parpadeos.
 *
 * @param random fuente de números en [0, 1).
 * @returns milisegundos hasta el siguiente parpadeo.
 */
export function nextBlink(random: () => number = Math.random): number {
  const { min, max } = MOTION.blink;
  return min + random() * (max - min);
}

/**
 * Desplazamiento de la mirada, en casillas, hacia un punto de la pantalla.
 *
 * @param box caja de la figura en pantalla.
 * @param x coordenada horizontal del puntero.
 * @param y coordenada vertical del puntero.
 * @returns la mirada en {-1, 0, 1} por eje (0 si el puntero está dentro de la zona muerta o fuera de alcance).
 */
export function gazeCell(box: { left: number; top: number; width: number; height: number }, x: number, y: number): { x: number; y: number } {
  const dx = x - (box.left + box.width / 2);
  const dy = y - (box.top + box.height / 2);
  if (Math.hypot(dx, dy) > MOTION.gaze.reach) return { x: 0, y: 0 };
  const dead = Math.max(box.width, box.height) * MOTION.gaze.dead;
  return { x: Math.abs(dx) < dead ? 0 : Math.sign(dx), y: Math.abs(dy) < dead ? 0 : Math.sign(dy) };
}

/** Control de la vida de una figura. */
export interface Life {
  /** Quita temporizadores y escuchas. */
  stop(): void;
}

/**
 * Da vida a una figura SVG: parpadea de vez en cuando (`data-blink`), sigue el puntero con la mirada y reacciona a
 * `pointerenter` (`data-poke="hover"`) y `click` (`data-poke="click"`). En `error` y `killed` no parpadea ni mira.
 *
 * @param svg figura ya pintada.
 * @param live devuelve `true` si hay movimiento completo, la ventana activa y uso reciente.
 * @returns el control para detenerla.
 */
export function startLife(svg: SVGSVGElement, live: () => boolean): Life {
  const timers = new Set<number>();
  let lastLook = 0;
  const after = (ms: number, fn: () => void): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  const calm = (): boolean => svg.dataset.state === 'error' || svg.dataset.state === 'killed';

  const blink = (): void => {
    if (live() && !calm()) {
      svg.setAttribute('data-blink', '');
      after(MOTION.blink.ms, () => svg.removeAttribute('data-blink'));
    }
    after(nextBlink(), blink);
  };
  after(nextBlink(), blink);

  const gaze = svg.querySelector<SVGGElement>('[data-part="gaze"]');
  const onMove = (e: PointerEvent): void => {
    if (!gaze || !live() || calm() || e.timeStamp - lastLook < MOTION.gaze.throttle) return;
    lastLook = e.timeStamp;
    const cell = gazeCell(svg.getBoundingClientRect(), e.clientX, e.clientY);
    gaze.style.translate = cell.x === 0 && cell.y === 0 ? '' : `${cell.x * CELL}px ${cell.y * CELL}px`;
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const poke = (kind: 'hover' | 'click') => (): void => {
    if (!live()) return;
    svg.setAttribute('data-poke', kind);
    after(MOTION.poke.ms, () => svg.removeAttribute('data-poke'));
  };
  const onEnter = poke('hover');
  const onClick = poke('click');
  svg.addEventListener('pointerenter', onEnter);
  svg.addEventListener('click', onClick);

  return {
    stop: () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      window.removeEventListener('pointermove', onMove);
      svg.removeEventListener('pointerenter', onEnter);
      svg.removeEventListener('click', onClick);
      svg.removeAttribute('data-blink');
      svg.removeAttribute('data-poke');
      if (gaze) gaze.style.translate = '';
    },
  };
}
