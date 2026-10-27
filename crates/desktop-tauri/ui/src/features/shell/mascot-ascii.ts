/**
 * Mascotas ASCII de las pieles CRT y TUI, como tablas de fotogramas portadas de `src/theme/mascot.rs`
 * (`TERMINAL`, `ROBOT`, `OWL` y `CASSETTE`): estados y poses según la herramienta.
 */
import type { MascotPose, MascotState } from './mascot.ts';

/** Personaje ASCII: terminal VT100, robot, búho nórdico o casete. */
export type AsciiKind = 'terminal' | 'robot' | 'owl' | 'cassette';

/** Orden de las poses en las tablas de `mascot.rs`. */
export const POSE_ORDER: readonly MascotPose[] = ['search', 'edit', 'shell', 'spawn', 'web', 'think', 'ready'];

/** Dibujo común del terminal (la pantalla cambia según el estado). */
export const TOP = ' ┌───┐ ';
export const BASE = ' └┬─┬┘ ';

/** Pantalla del terminal de cada estado en sus dos fotogramas; si coinciden, el estado no parpadea. */
export const SCREENS: Readonly<Record<MascotState, readonly [string, string]>> = {
  running: [' │>_ │ ', ' │>█ │ '],
  waiting: [' │?_ │ ', ' │?_ │ '],
  idle: [' │OK │ ', ' │_  │ '],
  ok: [' │OK │ ', ' │OK │ '],
  error: [' │ERR│ ', ' │ERR│ '],
  killed: [' │---│ ', ' │---│ '],
};

/** `true` si los dos fotogramas del terminal en ese estado son distintos (hay que animar). */
export function animates(state: MascotState): boolean {
  const [a, b] = SCREENS[state];
  return a !== b;
}

type Art3 = readonly [string, string, string];

const frame = (art: Art3): string => art.join('\n');
const same = (frames: readonly string[]): boolean => frames.every((f) => f === frames[0]);

/** Un solo fotograma si todos coinciden: así no hay nada que alternar. */
const collapse = (frames: readonly string[]): string[] => (same(frames) ? [frames[0]] : [...frames]);

/** Terminal: la pantalla cambia, el marco no. */
const term = (mid: string, base: string = BASE): string => frame([TOP, ` │${mid}│ `, base]);

const TERMINAL_POSES: Readonly<Record<MascotPose, readonly string[]>> = {
  search: ['?  ', ' ? ', '  ?', ' ? '].map((m) => term(m)),
  edit: ['>_ ', '>█ ', '>_ ', '>█ '].map((m) => term(m)),
  shell: ['$_ ', '$_ ', '$  ', '$  '].map((m) => term(m)),
  spawn: [term('>_ '), term('>_ ', ' └┬─┬┘.'), term('>_ ', ' └┬─┬┘+'), term('>_ ', ' └┬─┬┘++')],
  web: ['www', 'ww.', 'w..', '...'].map((m) => term(m)),
  think: ['.  ', '.. ', '...', '   '].map((m) => term(m)),
  ready: [term('_  ')],
};

const R_RUN: readonly Art3[] = [[' [◉_◉] ', ' /|▓|\\ ', '_⌨____ '], [' [◉_◉] ', ' \\|▓|/ ', '__⌨___ ']];
const R_SEARCH_A: Art3 = [' [◉_ ] ', ' /|▓|\\=', '_____ Q '];
const R_SEARCH_B: Art3 = [' [ _◉] ', ' /|▓|\\=', '____ Q  '];
const R_SHELL_A: Art3 = [' [◉_◉] ', ' /|▓|\\ ', '[>_ ]___'];
const R_SHELL_B: Art3 = [' [◉_◉] ', ' /|▓|\\ ', '[>  ]___'];
const R_READY: Art3 = [' [^_^] ', ' _|▓|_ ', '_______'];
const R_BLINK: Art3 = [' [-_-] ', ' _|▓|_ ', '_______'];
const spawn = (base: string): Art3 => [' [◉_◉] ', ' \\|▓|/ ', base];
const web = (base: string): Art3 => [' [◉_◉] ', ' /|▓|\\ ', base];
const think = (base: string): Art3 => [' [◉_◉]', ' /|▓|\\ ', base];

const ROBOT_STATUS: Readonly<Record<MascotState, readonly string[]>> = {
  running: R_RUN.map(frame),
  waiting: [frame([' [o_o]?', ' /|▓|\\ ', '_⏳_____'])],
  idle: [...Array.from({ length: 7 }, () => frame(R_READY)), frame(R_BLINK)],
  ok: [frame([' [^_^] ', ' \\|▓|/ ', '_✓_____']), frame([' [^_^] ', ' _|▓|_ ', '_✓_____'])],
  error: [frame([' [x_x] ', ' /|▓|\\ ', '_✗_____'])],
  killed: [frame([' [;_;] ', ' /|▓|\\ ', '_■_____'])],
};

const ROBOT_POSES: Readonly<Record<MascotPose, readonly string[]>> = {
  search: [R_SEARCH_A, R_SEARCH_B, R_SEARCH_A, R_SEARCH_B].map(frame),
  edit: [R_RUN[0], R_RUN[1], R_RUN[0], R_RUN[1]].map(frame),
  shell: [R_SHELL_A, R_SHELL_A, R_SHELL_B, R_SHELL_B].map(frame),
  spawn: ['_+______', '_+._____', '_+[o]___', '_+[o_o]_'].map((b) => frame(spawn(b))),
  web: ['(⊕)   ', '(⊗)   ', '(⊕)   ', '(⊙)   '].map((b) => frame(web(b))),
  think: ['_.     ', '_..    ', '_...   ', '_      '].map((b) => frame(think(b))),
  ready: [frame(R_READY)],
};

const TERMINAL_STATUS: Readonly<Record<MascotState, readonly string[]>> = Object.fromEntries(
  (Object.keys(SCREENS) as MascotState[]).map((s) => [s, SCREENS[s].map((mid) => frame([TOP, mid, BASE]))]),
) as Record<MascotState, string[]>;

const O_BODY = ' /)__) ';
const O_WING = ' (__(\\ ';
const O_FEET = '  " "  ';
const owl = (face: string, body: string = O_BODY, feet: string = O_FEET): string => frame([face, body, feet]);

const OWL_STATUS: Readonly<Record<MascotState, readonly string[]>> = {
  running: [owl(' {o,o} '), owl(' {o,o} ', O_WING)],
  waiting: [owl(' {o,o}?')],
  idle: [...Array.from({ length: 7 }, () => owl(' {o,o} ')), owl(' {-,-} ')],
  ok: [owl(' {^,^} '), owl(' {^,^} ', O_WING)],
  error: [owl(' {x,x} ')],
  killed: [owl(' {-,-} ')],
};

const OWL_POSES: Readonly<Record<MascotPose, readonly string[]>> = {
  search: [owl(' {o, } '), owl(' { ,o} '), owl(' {o, } '), owl(' { ,o} ')],
  edit: [owl(' {o,o} '), owl(' {o,o} ', O_WING), owl(' {o,o} '), owl(' {o,o} ', O_WING)],
  shell: [owl(' {o,o} ', O_BODY, '  >_   '), owl(' {o,o} ', O_BODY, '  >_   '), owl(' {o,o} ', O_BODY, '  >    '), owl(' {o,o} ', O_BODY, '  >    ')],
  spawn: [owl(' {o,o} ', O_WING), owl(' {o,o} ', O_WING, ' ." "  '), owl(' {o,o} ', O_WING, ' o" "  '), owl(' {o,o} ', O_WING, '{o}" " ')],
  web: [owl(' {o,o} ', O_BODY, '  " " ~'), owl(' {o,o} ', O_BODY, '  " "~ '), owl(' {o,o} ', O_BODY, '  " " ~'), owl(' {o,o} ', O_BODY, '  " "≈ ')],
  think: [owl(' {-,o} '), owl(' {o,-} '), owl(' {-,-} '), owl(' {o,o} ')],
  ready: [owl(' {^,^} ')],
};

const C_TOP = ' ╭──────╮ ';
const C_BASE = ' ╰─┴──┴─╯ ';
const tape = (mid: string): string => frame([C_TOP, mid, C_BASE]);
const reels = (mids: readonly [string, string, string, string]): string[] => mids.map(tape);

const CASSETTE_STATUS: Readonly<Record<MascotState, readonly string[]>> = {
  running: [tape(' │◐ ▬▬ ◐│ '), tape(' │◓ ▬▬ ◓│ ')],
  waiting: [tape(' │◐ ?? ◐│ ')],
  idle: [...Array.from({ length: 5 }, () => tape(' │★ ▬▬ ★│ ')), tape(' │◐ ▬▬ ◐│ ')],
  ok: [tape(' │★ ▬▬ ★│ ')],
  error: [tape(' │✕ ▬▬ ✕│ ')],
  killed: [tape(' │■ ▬▬ ■│ ')],
};

const CASSETTE_POSES: Readonly<Record<MascotPose, readonly string[]>> = {
  search: reels([' │◐ ?▬ ◐│ ', ' │◓ ▬? ◓│ ', ' │◑ ?▬ ◑│ ', ' │◒ ▬? ◒│ ']),
  edit: reels([' │◐ ▬▬ ◐│ ', ' │◓ ▬▬ ◓│ ', ' │◑ ▬▬ ◑│ ', ' │◒ ▬▬ ◒│ ']),
  shell: reels([' │◐ >_ ◐│ ', ' │◓ >_ ◓│ ', ' │◑ >  ◑│ ', ' │◒ >  ◒│ ']),
  spawn: reels([' │◐ +  ◐│ ', ' │◓ ++ ◓│ ', ' │◑ +++◑│ ', ' │◒ ++ ◒│ ']),
  web: reels([' │◐ ≈≈ ◐│ ', ' │◓ ≈~ ◓│ ', ' │◑ ~~ ◑│ ', ' │◒ ~≈ ◒│ ']),
  think: reels([' │◐ .  ◐│ ', ' │◓ .. ◓│ ', ' │◑ ...◑│ ', ' │◒    ◒│ ']),
  ready: [tape(' │◐ ▬▬ ◐│ ')],
};

const STATUS: Readonly<Record<AsciiKind, Readonly<Record<MascotState, readonly string[]>>>> = {
  terminal: TERMINAL_STATUS, robot: ROBOT_STATUS, owl: OWL_STATUS, cassette: CASSETTE_STATUS,
};
const POSES: Readonly<Record<AsciiKind, Readonly<Record<MascotPose, readonly string[]>>>> = {
  terminal: TERMINAL_POSES, robot: ROBOT_POSES, owl: OWL_POSES, cassette: CASSETTE_POSES,
};

/** Fotogramas de una línea para el chat y las cabeceras: en marcha cicla (`mini`), el resto es fijo. */
const MINI_RUN: Readonly<Record<AsciiKind, { frames: readonly string[]; tool: string }>> = {
  terminal: { frames: ['[>_]', '[> ]', '[>_]', '[> ]'], tool: '#' },
  robot: { frames: ['[◉_◉]', '[◉_◎]', '[◎_◉]', '[◉_◉]'], tool: '⌨' },
  owl: { frames: ['{o,o}', '{o, }', '{ ,o}', '{-,-}'], tool: '·' },
  cassette: { frames: ['◐▬◐', '◓▬◓', '◑▬◑', '◒▬◒'], tool: '♪' },
};
const MINI_STILL: Readonly<Record<AsciiKind, Readonly<Record<Exclude<MascotState, 'running'>, string>>>> = {
  terminal: { waiting: '[?_]', idle: '[OK]', ok: '[OK]', error: '[ERR]', killed: '[---]' },
  robot: { waiting: '[o_o]?', idle: '[^_^]', ok: '[^_^]', error: '[x_x]', killed: '[;_;]' },
  owl: { waiting: '{o,o}?', idle: '{o,o}', ok: '{^,^}', error: '{x,x}', killed: '{-,-}' },
  cassette: { waiting: '◐??◐', idle: '★▬★', ok: '★▬★', error: '✕▬✕', killed: '■▬■' },
};

/**
 * Fotogramas (3 líneas cada uno) del personaje: los de la pose si la hay y está trabajando; si no, los del estado.
 *
 * @param kind personaje.
 * @param state estado de la sesión.
 * @param pose pose de la herramienta en curso, o `null`.
 * @returns uno o más fotogramas; un solo elemento si no hay nada que alternar.
 */
export function asciiFrames(kind: AsciiKind, state: MascotState, pose: MascotPose | null): string[] {
  const frames = pose && state === 'running' ? POSES[kind][pose] : STATUS[kind][state];
  return collapse(frames);
}

/**
 * Fotogramas de una línea (`mini_robot` de `robots.rs`): el icono de la herramienta se añade solo mientras trabaja.
 *
 * @param kind personaje.
 * @param state estado de la sesión.
 * @param usingTool `true` si hay una herramienta en curso.
 */
export function asciiMini(kind: AsciiKind, state: MascotState, usingTool: boolean): string[] {
  if (state !== 'running') return [MINI_STILL[kind][state]];
  const { frames, tool } = MINI_RUN[kind];
  return frames.map((f) => (usingTool ? `${f}${tool}` : f));
}
