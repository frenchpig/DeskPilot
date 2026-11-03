/* Voz de «golpe»: la banda de ladrones que roba corazones. Misma forma que ThemeManifest.voice. */
window.TEMA_VOICE = {
  brand: 'golpe de teatro',
  prompt: '▶ ',
  assistant: 'Cómplice',
  user: '★',
  live: 'Ejecutando el golpe',
  idle: 'En el escondite',
  waiting: 'Tómate tu tiempo',
};

/*
 * Letras de nota de rescate para los títulos (solo prototipo; en el port sería un componente `<Ransom>`):
 * cada letra se envuelve en un span `.rn` con una de 6 variantes tipográficas (ver skin.css).
 * El texto accesible queda en un `.sr-only` y las letras van `aria-hidden`.
 */
(() => {
  'use strict';
  const TARGETS = '.tree__brand-name, .abar__title, .side .pane__title > span:first-child';
  const VARIANTS = 6;

  /** Envuelve el texto de `el` en palabras (no se parten) y letras con variante `rn-N`. */
  function ransom(el) {
    const text = el.textContent.trim();
    if (!text || el.dataset.ransom) return;
    let i = 0;
    const words = text.split(/\s+/).map((w) => {
      const letters = [...w].map((ch) => {
        const v = (i * 5 + 2) % VARIANTS;
        const cased = (i * 7 + 1) % 3 === 0 ? ch.toLowerCase() : ch.toUpperCase();
        i += 1;
        return `<span class="rn rn-${v}" aria-hidden="true">${cased}</span>`;
      });
      return `<span class="rn-w" aria-hidden="true">${letters.join('')}</span>`;
    });
    el.dataset.ransom = '1';
    el.innerHTML = `<span class="sr-only">${text}</span>${words.join(' ')}`;
  }

  document.addEventListener('DOMContentLoaded', () => document.querySelectorAll(TARGETS).forEach(ransom));
})();
