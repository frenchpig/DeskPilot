/* Controles del laboratorio: escenarios, ancho del chat y piel. */
(() => {
  const D = window.PROTO_DATA;
  const SKINS = ['noche', 'unix'];

  document.querySelectorAll('[data-scenario]').forEach((btn) => btn.addEventListener('click', () => {
    const s = btn.dataset.scenario;
    if (s === 'ask3') window.QuestionSheet.open(D.ask3);
    else if (s === 'ask1') window.QuestionSheet.open(D.ask1);
    else if (s === 'swarm') window.Swarm.start(D.swarm);
    else if (s === 'pause') {
      const on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? 'Reanudar' : 'Pausar';
      window.Swarm.setPaused(on);
    }
  }));

  document.getElementById('chat-width').addEventListener('change', (e) => {
    document.documentElement.style.setProperty('--chat-w', `${e.target.value}px`);
    requestAnimationFrame(() => window.QuestionSheet.rerender());
  });

  document.getElementById('skin-toggle').addEventListener('click', (e) => {
    const root = document.documentElement;
    const next = SKINS[(SKINS.indexOf(root.dataset.skin) + 1) % SKINS.length];
    root.dataset.skin = next;
    e.currentTarget.textContent = `Piel: ${next}`;
  });

  /* Arranque con ambas cosas a la vista: subagentes trabajando y, poco después, una pregunta. */
  window.Swarm.start(D.swarm);
  setTimeout(() => window.QuestionSheet.open(D.ask3), 1200);
})();
