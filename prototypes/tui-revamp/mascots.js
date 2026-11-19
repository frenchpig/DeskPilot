/* Mascotas de la piel TUI: dibujadas con caracteres de celda (box-drawing, braille, bloques). Cada estado tiene su cara, su efecto flotante y sus patas. */

const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const WAVE = ['▁▃▅▃▁', '▃▅▃▁▃', '▅▃▁▃▅', '▃▁▃▅▃'];
const REEL = ['◐', '◓', '◑', '◒'];
const pad = (s, n) => s.padEnd(n);

/** Efecto sobre la cabeza según estado y fotograma. */
function floater(mood, t, w) {
  const c = Math.floor(w / 2);
  const put = (s) => ' '.repeat(Math.max(0, c - Math.floor(s.length / 2))) + s;
  if (mood === 'running') return put(SPIN[t % SPIN.length]);
  if (mood === 'waiting') return put(t % 6 < 3 ? '?' : ' ');
  if (mood === 'idle') return put(['z', 'zz', 'zZ', 'Zz', 'Z', ' '][Math.floor(t / 3) % 6]);
  return put(t % 4 < 2 ? '✖' : '!');
}

const TERMINAL = {
  w: 7,
  draw(mood, t) {
    const blink = mood === 'running' && t % 24 > 21;
    const eyes = { running: blink ? '─ ─' : t % 8 < 4 ? '◉ ◉' : '◎ ◎', waiting: t % 10 < 5 ? '• °' : '° •', idle: '─ ─', error: '✖ ✖' }[mood];
    const mouth = { running: WAVE[t % 4], waiting: '  ─  ', idle: '  ‿  ', error: t % 2 ? '▚▞▚▞▚' : '▞▚▞▚▞' }[mood];
    const legs = mood === 'running' ? (t % 4 < 2 ? ' ╵   ╷ ' : ' ╷   ╵ ') : mood === 'error' ? ' ╵   ╵ ' : ' ╵   ╵ ';
    return [floater(mood, t, 7), '╭─────╮', `│ ${eyes} │`, `│${mouth}│`, '╰─┬─┬─╯', legs].join('\n');
  },
};

const OWL = {
  w: 7,
  draw(mood, t) {
    const blink = mood === 'running' && t % 20 > 18;
    const eyes = { running: blink ? '─v─' : t % 8 < 4 ? '◉v◉' : '◎v◎', waiting: t % 10 < 5 ? '◎v◎' : '○v○', idle: '─v─', error: '✖v✖' }[mood];
    const wings = mood === 'running' ? (t % 6 < 3 ? '╭╯░░░╰╮' : '┘╯░░░╰└') : mood === 'error' ? '╭╯▒▒▒╰╮' : '╭╯░░░╰╮';
    return [floater(mood, t, 7), ' ^─^─^ ', ` │${eyes}│ `, wings, ' ╰┘ └╯ '].join('\n');
  },
};

const CASSETTE = {
  w: 9,
  draw(mood, t) {
    const r = mood === 'running' ? REEL[t % 4] : mood === 'waiting' ? (t % 8 < 4 ? '◐' : '◑') : mood === 'idle' ? '○' : '✖';
    const r2 = mood === 'running' ? REEL[(t + 2) % 4] : r;
    const tape = mood === 'error' ? (t % 2 ? ' ∿≈~∿≈~∿ ' : ' ~∿≈~∿≈~ ') : '         ';
    return [floater(mood, t, 9), '┌───────┐', `│(${r})─(${r2})│`, '│ ╰───╯ │', '└─┴───┴─┘', tape].join('\n');
  },
};

export const MASCOTS = { terminal: TERMINAL, owl: OWL, cassette: CASSETTE };

/**
 * Anima una mascota en un `<pre>` a ~8 fps; el estado y el tipo se leen en cada fotograma.
 * @param {HTMLElement} el `<pre>` destino
 * @param {() => string} getMood running | waiting | idle | error
 * @param {() => string} getKind terminal | owl | cassette
 * @param {() => string} getLevel nivel de movimiento (full | subtle | none)
 */
export function mascotLoop(el, getMood, getKind, getLevel) {
  let t = 0;
  const step = () => {
    if (!el.isConnected) return;
    const mood = getMood();
    el.dataset.mood = mood;
    el.textContent = MASCOTS[getKind()].draw(mood, getLevel() === 'none' ? 0 : t++);
  };
  step();
  setInterval(() => { if (!document.hidden) step(); }, 130);
}

export { SPIN, pad };
