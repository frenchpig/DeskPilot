/*
 * Sonido opcional del tema «pizarra»: sintetizado con WebAudio (sin archivos), APAGADO por defecto y solo al cambiar de mood.
 * El interruptor vive dentro del tema (pie del árbol, junto a «Comandos») y no se recuerda entre cargas: cada visita arranca en silencio.
 */
(() => {
  'use strict';

  const MASTER_GAIN = 0.14;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const root = document.documentElement;
  let ctx = null;
  let enabled = false;
  let lastMood = root.dataset.mood;

  /** Crea (una sola vez, tras un gesto del usuario) el contexto de audio y su ganancia maestra. */
  function ensureContext() {
    if (ctx || !Ctx) return ctx;
    ctx = new Ctx();
    const master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(ctx.destination);
    ctx.master = master;
    return ctx;
  }

  /**
   * Tono con envolvente corta. `freqs` es una lista de [segundos, hercios] para la curva de afinación.
   * @param {OscillatorType} type forma de onda
   * @param {Array<[number, number]>} freqs puntos de la curva de frecuencia (tiempo relativo, Hz)
   * @param {number} at inicio en segundos relativos a ahora
   * @param {number} dur duración total en segundos
   * @param {number} vol volumen relativo (0-1)
   * @param {number} [vibrato] profundidad de vibrato en Hz
   */
  function tone(type, freqs, at, dur, vol, vibrato = 0) {
    const t0 = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqs[0][1], t0 + freqs[0][0]);
    for (const [t, f] of freqs.slice(1)) osc.frequency.exponentialRampToValueAtTime(f, t0 + t);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(ctx.master);
    if (vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 9;
      depth.gain.value = vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur);
    }
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** Ráfaga de ruido filtrado que se apaga: el cuerpo de la explosión. */
  function blast(at, dur, vol) {
    const t0 = ctx.currentTime + at;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = buf;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, t0);
    filter.frequency.exponentialRampToValueAtTime(110, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(ctx.master);
    src.start(t0);
  }

  /** Un efecto por mood, todos de menos de un segundo. */
  const EFFECTS = {
    idle() { tone('sine', [[0, 520], [0.09, 330]], 0, 0.12, 0.5); },
    running() { tone('triangle', [[0, 190], [0.14, 640], [0.4, 210]], 0, 0.45, 0.9, 14); },
    waiting() {
      tone('sine', [[0, 1180], [0.22, 1560], [0.45, 1180]], 0, 0.5, 0.45, 18);
      tone('sine', [[0, 1180], [0.22, 1560], [0.45, 1180]], 0.6, 0.5, 0.35, 18);
    },
    ok() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', [[0, f]], i * 0.07, 0.3, 0.45)); },
    error() { blast(0, 0.7, 1); tone('sine', [[0, 110], [0.5, 38]], 0, 0.6, 1); },
  };

  /** Reproduce el efecto del mood si el sonido está encendido. */
  function playMood(mood) {
    if (!enabled || !ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    (EFFECTS[mood] || EFFECTS.idle)();
  }

  /** Inserta el interruptor en el pie del árbol. */
  function mountToggle() {
    const foot = document.querySelector('.tree__foot');
    if (!foot) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn tree__sound';
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = '<span class="snd__icon" aria-hidden="true"></span><span class="snd__text">Sonido: apagado</span>';
    if (!Ctx) { btn.disabled = true; btn.title = 'Este navegador no tiene WebAudio'; }
    btn.addEventListener('click', () => {
      enabled = !enabled;
      if (enabled) { ensureContext(); void ctx.resume(); }
      btn.setAttribute('aria-pressed', String(enabled));
      btn.querySelector('.snd__text').textContent = enabled ? 'Sonido: encendido' : 'Sonido: apagado';
      if (enabled) EFFECTS.idle();
    });
    foot.appendChild(btn);
  }

  new MutationObserver(() => {
    const mood = root.dataset.mood;
    if (mood === lastMood) return;
    lastMood = mood;
    playMood(mood);
  }).observe(root, { attributes: true, attributeFilter: ['data-mood'] });

  mountToggle();
})();
