/* Manivela del rail: gira a saltos de 30°, se arrastra con el puntero o se acciona con el teclado; cada diente dispara `onTick`. Atascada en el error: solo se desatasca dándole cuerda. */
import { animate } from 'anime';
import { calm, motion as M } from './motion.config.js';

/**
 * Crea la manivela sobre `el` (un botón con `.crank__arm` dentro).
 * @param {HTMLElement} el Botón de la manivela.
 * @param {{onTick:(n:number)=>void, onJam:()=>void}} cb `onTick` recibe los dientes acumulados; `onJam` se llama al intentar girarla atascada.
 * @returns {{setAuto:(on:boolean)=>void, setJam:(on:boolean)=>void, ticks:()=>number}} Control.
 */
export function createCrank(el, { onTick, onJam }) {
  const arm = el.querySelector('.crank__arm'), STEP = 360 / M.crank.ticks;
  let angle = 0, total = 0, jammed = false, auto = false, drag = null;

  const show = () => { arm.style.transform = `rotate(${angle}deg)`; };
  function turn(n) {
    if (jammed) { onJam?.(); if (!calm()) animate(arm, { translateX: [{ to: -2, duration: 40 }, { to: 2, duration: 50 }, { to: 0, duration: 60 }], ease: 'linear' }); return; }
    angle += n * STEP; total += Math.abs(n); show(); onTick?.(total);
  }

  el.addEventListener('keydown', (e) => {
    if (['Enter', ' ', 'ArrowRight', 'ArrowUp'].includes(e.key)) { e.preventDefault(); turn(1); }
    if (['ArrowLeft', 'ArrowDown'].includes(e.key)) { e.preventDefault(); turn(-1); }
  });
  el.addEventListener('pointerdown', (e) => {
    const r = el.getBoundingClientRect(); drag = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, last: Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)), acc: 0, moved: false };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const a = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
    let d = (a - drag.last) * 180 / Math.PI; if (d > 180) d -= 360; if (d < -180) d += 360;
    drag.last = a; drag.acc += d;
    while (Math.abs(drag.acc) >= STEP) { const s = Math.sign(drag.acc); drag.acc -= s * STEP; drag.moved = true; turn(s); }
  });
  el.addEventListener('pointerup', () => { if (drag && !drag.moved) turn(1); drag = null; });
  el.addEventListener('pointercancel', () => { drag = null; });

  setInterval(() => { if (auto && !jammed && !calm() && !document.hidden) { angle += STEP; show(); } }, 1000 / M.crank.auto / (M.crank.ticks / 4));

  return {
    setAuto(on) { auto = on; },
    setJam(on) { jammed = on; el.classList.toggle('is-jam', on); el.setAttribute('aria-label', on ? 'Manivela atascada: dale cuerda para reparar' : 'Manivela: dale cuerda'); },
    ticks: () => total,
  };
}
