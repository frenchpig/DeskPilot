/**
 * Sprites de píxeles de la piel «verbos»: tres personajes de aventura gráfica (loro, calavera y cangrejo) dibujados en una
 * rejilla de 20x20 con la paleta EGA de la época. Cada pieza es una rejilla ASCII (una letra por color, `.` = vacío) que se
 * convierte en datos de `<path>` (un trazo por color); `Mascot.svelte` las pinta y `mascot.css` las mueve por `data-part`.
 */

/** Lado de la rejilla de todos los sprites (la caja del dibujo es cuadrada). */
export const GRID = 20;

/** Una letra por color de la paleta; los tonos de cada figura viven aquí para que `mascot.css` solo mueva piezas. */
const PALETTE: Readonly<Record<string, string>> = {
  a: '#e04a3c',
  b: '#3d7bf0',
  c: '#f19a2e',
  d: '#b8651a',
  e: '#f7d23e',
  f: '#2a4fb5',
  g: '#f4f0e6',
  h: '#9a94ab',
  i: '#15131f',
  j: '#4a4170',
  k: '#fff3a0',
  l: '#ff6b5a',
  o: '#e8532d',
  p: '#ff8a5b',
  q: '#9c2a17',
  s: '#c9c2d6',
  u: '#7ff4ff',
};

/** Una pieza o un grupo: `rows` se dibuja desde (`x`, `y`) y `kids` van dentro de su `<g data-part>`. */
interface Def {
  name: string;
  x?: number;
  y?: number;
  rows?: readonly string[];
  kids?: readonly Def[];
}

/** Un trazo de un solo color. */
export interface Path {
  fill: string;
  d: string;
}

/** Pieza ya convertida a trazos, lista para pintar. */
export interface Shape {
  name: string;
  paths: readonly Path[];
  kids: readonly Shape[];
}

/**
 * Convierte una rejilla ASCII en trazos, fusionando los tramos contiguos de cada fila.
 *
 * @param rows filas de la rejilla; cada letra es un color de `PALETTE` y `.` o espacio es vacío.
 * @param x0 columna absoluta de la primera columna.
 * @param y0 fila absoluta de la primera fila.
 * @returns un trazo por color.
 * @throws Error si una letra no está en la paleta.
 */
export function pathsOf(rows: readonly string[], x0: number, y0: number): Path[] {
  const byColor = new Map<string, string[]>();
  rows.forEach((row, dy) => {
    let dx = 0;
    while (dx < row.length) {
      const letter = row[dx];
      if (letter === '.' || letter === ' ') {
        dx++;
        continue;
      }
      const fill = PALETTE[letter];
      if (!fill) throw new Error(`Letra sin color en un sprite de verbos: «${letter}»`);
      let end = dx;
      while (end + 1 < row.length && row[end + 1] === letter) end++;
      const width = end - dx + 1;
      byColor.set(fill, [...(byColor.get(fill) ?? []), `M${x0 + dx} ${y0 + dy}h${width}v1h-${width}z`]);
      dx = end + 1;
    }
  });
  return [...byColor].map(([fill, parts]) => ({ fill, d: parts.join('') }));
}

/** Pasa una definición a trazos (con sus hijos). */
function shape(def: Def): Shape {
  return {
    name: def.name,
    paths: def.rows ? pathsOf(def.rows, def.x ?? 0, def.y ?? 0) : [],
    kids: (def.kids ?? []).map(shape),
  };
}

/** Loro pirata (el de la maqueta): sombrero, pico amarillo, ala azul y cola a rayas. */
const LORO: readonly Def[] = [
  { name: 'tail', x: 1, y: 14, rows: ['...aa', '..aab', '.aab.', '.ab..', 'aab..', 'bb...'] },
  { name: 'leg-back', x: 7, y: 17, rows: ['.c.', '.c.', 'ccc'] },
  { name: 'leg-front', x: 10, y: 17, rows: ['.c.', '.c.', 'ccc'] },
  { name: 'scratch', x: 12, y: 10, rows: ['..ddd', '....d', '....d', '...d.', '..d..', '.d...', 'd....'] },
  {
    name: 'body',
    x: 5,
    y: 10,
    rows: ['.aaaaaaaa..', 'aaaaaaaaaa.', 'aaaaaaaaaaa', 'aaaaaaaaaaa', '.aaaaaaaaa.', '.aaaaaaaa..', '..aaaaaa...'],
  },
  { name: 'belly', x: 12, y: 11, rows: ['.cc.', '.ccc', '.ccc', 'ccc.'] },
  { name: 'wing', x: 5, y: 11, rows: ['bbbbbb.', 'bbbbbbb', 'eeeeeee', '.bbbbbb', '.bbbbb.', '.bbb...', '.ff....'] },
  { name: 'head', x: 5, y: 6, rows: ['aaaaaaaaaa', 'aaaaggggga', 'aaaaggggga', 'aaaaggggga'] },
  { name: 'beak-bottom', x: 14, y: 9, rows: ['hhh'] },
  { name: 'beak-top', x: 15, y: 6, rows: ['eee.', 'eeee', 'eeee', '..dd'] },
  { name: 'eye-open', x: 11, y: 7, rows: ['ii', 'ii'] },
  { name: 'eye-happy', x: 10, y: 7, rows: ['.i.', 'i.i'] },
  { name: 'eye-x', x: 10, y: 7, rows: ['i.i', '.i.', 'i.i'] },
  {
    name: 'hat',
    x: 2,
    y: 1,
    rows: ['.....jjjjj.....', '....jgigigj....', '....jjjgjjj....', '.jjjjjjjjjjjjj.', 'jeeeeeeeeeeeeej'],
  },
];

/** Calavera parlante con pañuelo y pendiente: la mandíbula (`jaw`) se mueve sola sobre la boca oscura (`mouth`). */
const CALAVERA: readonly Def[] = [
  { name: 'bone', x: 1, y: 16, rows: ['gg..........gg', 'gggggggggggggg', 'ss..........ss'] },
  { name: 'mouth', x: 4, y: 12, rows: ['iiiiiiii', 'iiiiiiii'] },
  { name: 'jaw', x: 4, y: 12, rows: ['gigeggig', '.gggggg.', '..gggg..'] },
  {
    name: 'head',
    kids: [
      {
        name: 'cranium',
        x: 2,
        y: 3,
        rows: [
          '..gggggggg..',
          '.gggggggggg.',
          'gggggggggggg',
          'gggggggggggg',
          'gggggggggggs',
          'gggggggggggs',
          'gggggggggggs',
          '.gggggggggs.',
          '..ggggggss..',
        ],
      },
      { name: 'bandana', x: 0, y: 4, rows: ['...aaaaaaaaaa.', '..aaagaagaagaa', 'aa............'] },
      { name: 'earring', x: 14, y: 8, rows: ['e', 'e'] },
      { name: 'nose', x: 7, y: 10, rows: ['ii'] },
      { name: 'eye-open', x: 4, y: 7, rows: ['iii..iii', 'iii..iii', 'iii..iii'] },
      { name: 'pupil', x: 5, y: 8, rows: ['u....u'] },
      { name: 'eye-happy', x: 4, y: 7, rows: ['.i....i.', 'i.i..i.i'] },
      { name: 'eye-x', x: 4, y: 7, rows: ['i.i..i.i', '.i....i.', 'i.i..i.i'] },
    ],
  },
];

/** Cangrejo de ojos saltones con sombrero de capitán: marcha de lado y alterna dos juegos de patas. */
const CANGREJO: readonly Def[] = [
  { name: 'legs-a', x: 5, y: 16, rows: ['.q....q.', 'qq....qq'] },
  { name: 'legs-b', x: 7, y: 16, rows: ['.q....q.', 'qq....qq'] },
  { name: 'claw-l', x: 0, y: 7, rows: ['p.p.', 'oooo', 'oooo', '.ooo', '..oo', '..oo'] },
  { name: 'claw-r', x: 16, y: 7, rows: ['.p.p', 'oooo', 'oooo', 'ooo.', 'oo..', 'oo..'] },
  { name: 'stalks', x: 6, y: 8, rows: ['o......o', 'o......o'] },
  {
    name: 'body',
    x: 4,
    y: 10,
    rows: ['..oppooooo..', '.oppooooooo.', 'oooooooooooo', 'oooooooooooo', '.oooooooooo.', '..qqqqqqqq..'],
  },
  { name: 'hat', x: 8, y: 8, rows: ['.jj.', 'jggj'] },
  { name: 'eye-white', x: 5, y: 5, rows: ['ggg....ggg', 'ggg....ggg', 'ggg....ggg'] },
  { name: 'eye-open', x: 6, y: 6, rows: ['i......i', 'i......i'] },
  { name: 'eye-happy', x: 5, y: 6, rows: ['.i......i.', 'i.i....i.i'] },
  { name: 'eye-x', x: 5, y: 5, rows: ['i.i....i.i', '.i......i.', 'i.i....i.i'] },
  { name: 'mouth-flat', x: 8, y: 13, rows: ['iiii'] },
  { name: 'mouth-smile', x: 8, y: 12, rows: ['i..i', '.ii.'] },
  { name: 'mouth-frown', x: 8, y: 12, rows: ['.ii.', 'i..i'] },
];

/** Figuras de la piel, por la variante que elige `variantOf`. */
export type Variant = 'loro' | 'calavera' | 'cangrejo';

/** Piezas de cada figura en orden de dibujo (de atrás hacia delante). */
export const FIGURES: Readonly<Record<Variant, readonly Shape[]>> = {
  loro: LORO.map(shape),
  calavera: CALAVERA.map(shape),
  cangrejo: CANGREJO.map(shape),
};

/** Marcas de estado, en la esquina superior derecha de todas las figuras: reloj de arena, «?», destello y «!». */
export const MARKS: readonly Shape[] = [
  { name: 'mark-busy', x: 15, y: 0, rows: ['eeeee', '.eee.', '..e..', '.eee.', 'eeeee'] },
  { name: 'mark-waiting', x: 16, y: 0, rows: ['eee', '..e', '.e.', '...', '.e.'] },
  { name: 'mark-ok', x: 16, y: 0, rows: ['.k.', 'kkk', '.k.'] },
  { name: 'mark-error', x: 17, y: 0, rows: ['ll', 'll', 'll', '..', 'll'] },
].map(shape);

/** Utensilio de cada pose (5x5, abajo a la derecha): lupa, lápiz, indicador, ramas, globo y puntos suspensivos. */
const GLYPHS: Readonly<Record<string, Def>> = {
  search: { name: 'art', rows: ['.uuu.', 'u...u', 'u...u', '.uuu.', '....u'] },
  edit: { name: 'art', rows: ['...uu', '..uuu', '.uuu.', 'uuu..', 'u....'] },
  shell: {
    name: 'art',
    kids: [
      { name: 'prompt', rows: ['u....', '.u...', 'u....', '.....', '.....'] },
      { name: 'cursor', rows: ['.....', '.....', '.....', '.....', '..uuu'] },
    ],
  },
  spawn: { name: 'art', rows: ['..u..', '..u..', 'uuuuu', 'u...u', 'u...u'] },
  web: { name: 'art', rows: ['.uuu.', 'u.u.u', 'uuuuu', 'u.u.u', '.uuu.'] },
  think: {
    name: 'art',
    kids: [
      { name: 'dot-a', rows: ['.....', '.....', 'u....', '.....', '.....'] },
      { name: 'dot-b', rows: ['.....', '.....', '..u..', '.....', '.....'] },
      { name: 'dot-c', rows: ['.....', '.....', '....u', '.....', '.....'] },
    ],
  },
};

/** Posición (columna, fila) de la esquina superior izquierda del utensilio de la pose. */
export const GLYPH_AT = [15, 15] as const;

/**
 * Figura que corresponde a un `kind` del catálogo.
 *
 * @param kind identificador de mascota (`verbos-loro`, `verbos-calavera`, `verbos-cangrejo`).
 * @returns la variante; cualquier otro valor cae en el loro, la de por defecto.
 */
export function variantOf(kind: string | undefined): Variant {
  return kind === 'verbos-calavera' ? 'calavera' : kind === 'verbos-cangrejo' ? 'cangrejo' : 'loro';
}

/**
 * Utensilio de una pose, ya dibujado.
 *
 * @param pose pose de la mascota (`ready` y desconocidas no llevan utensilio).
 * @returns la pieza, o `null` si la pose no lleva utensilio.
 */
export function glyphOf(pose: string | null): Shape | null {
  const def = pose ? GLYPHS[pose] : undefined;
  return def ? shape({ ...def, x: GLYPH_AT[0], y: GLYPH_AT[1], kids: def.kids?.map((k) => ({ ...k, x: GLYPH_AT[0], y: GLYPH_AT[1] })) }) : null;
}
