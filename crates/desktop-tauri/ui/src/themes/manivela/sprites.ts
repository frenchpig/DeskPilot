/**
 * Sprites de píxeles de la piel «manivela»: tres juguetes de cuerda (pato, gato, robot) dibujados en una rejilla de
 * 32x32 con solo dos tintas. Cada pieza es una cadena de datos de `<path>`; el color lo pone `mascot.css`
 * (`.mn-i` = tinta, `.mn-p` = papel), así la pantalla invertida del estado `error` también invierte la figura.
 *
 * Las siluetas se escriben como rejillas ASCII (`o` relleno de papel, `#` tinta) y el contorno de un píxel se genera solo.
 */

/** Una pieza dibujada: relleno de papel y/o trazo de tinta, como datos de `<path>`. */
export interface Part {
  name: string;
  paper?: string;
  ink?: string;
}

/** Un juguete: sus piezas y dónde caen los adornos que comparten todos (marcas y utensilio de la pose). */
export interface Variant {
  /** Piezas fuera de la figura (la línea de suelo): no se mueven con ella. */
  ground: Part[];
  /** Piezas de la figura en orden de dibujo (de atrás hacia delante). */
  figure: Part[];
  /** Esquina superior izquierda del utensilio de la pose (rejilla de 8x8). */
  glyph: readonly [number, number];
  /** Desplazamiento de las Zzz respecto de su sitio base (arriba a la derecha). */
  zzz: readonly [number, number];
  /** Lado hacia el que quedan las rayas de velocidad. */
  run: 'left' | 'right';
}

/** Lado de la rejilla de todos los sprites. */
export const GRID = 32;

/** Arma una ruta de `<path>` con una celda de 1x1 por píxel, fusionando los tramos contiguos de cada fila. */
function pathOf(cells: ReadonlySet<string>): string {
  const rows = new Map<number, number[]>();
  for (const key of cells) {
    const [x, y] = key.split(',').map(Number);
    rows.set(y, [...(rows.get(y) ?? []), x]);
  }
  const out: string[] = [];
  for (const [y, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
    xs.sort((a, b) => a - b);
    let start = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      if (xs[i] === xs[i - 1] + 1) continue;
      const width = xs[i - 1] - start + 1;
      out.push(`M${start} ${y}h${width}v1h-${width}z`);
      start = xs[i];
    }
  }
  return out.join('');
}

/**
 * Dibuja una silueta a partir de una rejilla ASCII.
 *
 * @param rows filas de la rejilla: `o` = papel, `#` = tinta, cualquier otro carácter = vacío.
 * @param x0 columna absoluta de la primera columna de la rejilla.
 * @param y0 fila absoluta de la primera fila de la rejilla.
 * @param outline si es `true`, añade el contorno de tinta de un píxel alrededor de lo dibujado (vecinos de 4 direcciones).
 * @returns los datos de `<path>` del papel y de la tinta.
 */
export function shape(rows: readonly string[], x0 = 0, y0 = 0, outline = true): { paper: string; ink: string } {
  const paper = new Set<string>();
  const ink = new Set<string>();
  rows.forEach((row, dy) => {
    [...row].forEach((ch, dx) => {
      if (ch === 'o') paper.add(`${x0 + dx},${y0 + dy}`);
      else if (ch === '#') ink.add(`${x0 + dx},${y0 + dy}`);
    });
  });
  if (outline) {
    const solid = new Set([...paper, ...ink]);
    for (const key of solid) {
      const [x, y] = key.split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = `${x + dx},${y + dy}`;
        if (!solid.has(n) && x + dx >= 0 && y + dy >= 0 && x + dx < GRID && y + dy < GRID) ink.add(n);
      }
    }
  }
  return { paper: pathOf(paper), ink: pathOf(ink) };
}

/** Tinta en puntos sueltos (coordenadas absolutas). */
function dots(points: ReadonlyArray<readonly [number, number]>): string {
  return pathOf(new Set(points.map(([x, y]) => `${x},${y}`)));
}

/** Línea de suelo punteada: un píxel de cada dos. */
function groundLine(y: number, from: number, to: number): Part {
  const points: Array<[number, number]> = [];
  for (let x = from; x <= to; x += 2) points.push([x, y]);
  return { name: 'shadow', ink: dots(points) };
}

/** Pieza con silueta ASCII (papel + tinta + contorno). */
function solid(name: string, rows: readonly string[], x0: number, y0: number, outline = true): Part {
  return { name, ...shape(rows, x0, y0, outline) };
}

/** Pieza solo de tinta (detalles dentro de una silueta). */
function inked(name: string, points: ReadonlyArray<readonly [number, number]>, paper: ReadonlyArray<readonly [number, number]> = []): Part {
  return { name, ink: dots(points), ...(paper.length ? { paper: dots(paper) } : {}) };
}

/** Espeja una lista de puntos respecto de la columna central de un eje (`axis` = 33 - x para el eje 16.5). */
function mirror(points: ReadonlyArray<readonly [number, number]>, sum: number): Array<[number, number]> {
  return points.map(([x, y]) => [sum - x, y]);
}

/** El pato del prototipo: dibujado a mano, píxel a píxel. */
const DUCK: Variant = {
  ground: [groundLine(31, 2, 28)],
  glyph: [1, 1],
  zzz: [0, 0],
  run: 'left',
  figure: [
    { name: 'feet', ink: 'M8 29h3v1h-3zM15 29h3v1h-3zM8 30h4v1h-4zM15 30h4v1h-4z' },
    {
      name: 'body',
      paper:
        'M19 8h5v1h-5zM18 9h7v1h-7zM17 10h9v1h-9zM17 11h9v1h-9zM17 12h9v1h-9zM17 13h9v1h-9zM17 14h5v1h-5zM23 14h3v1h-3zM18 15h7v1h-7zM17 16h7v1h-7zM9 17h14v1h-14zM7 18h16v1h-16zM4 19h18v1h-18zM4 20h18v1h-18zM4 21h19v1h-19zM5 22h1v1h-1zM7 22h1v1h-1zM9 22h1v1h-1zM11 22h1v1h-1zM13 22h1v1h-1zM15 22h1v1h-1zM17 22h1v1h-1zM19 22h1v1h-1zM21 22h2v1h-2zM4 23h19v1h-19zM5 24h1v1h-1zM7 24h1v1h-1zM9 24h1v1h-1zM11 24h1v1h-1zM13 24h1v1h-1zM15 24h1v1h-1zM17 24h1v1h-1zM19 24h1v1h-1zM21 24h1v1h-1zM6 25h3v1h-3zM10 25h3v1h-3zM14 25h3v1h-3zM18 25h4v1h-4zM7 26h1v1h-1zM9 26h1v1h-1zM11 26h1v1h-1zM13 26h1v1h-1zM15 26h1v1h-1zM17 26h1v1h-1zM19 26h1v1h-1zM9 27h9v1h-9z',
      ink:
        'M19 7h5v1h-5zM18 8h1v1h-1zM24 8h1v1h-1zM17 9h1v1h-1zM25 9h1v1h-1zM16 10h1v1h-1zM26 10h1v1h-1zM16 11h1v1h-1zM26 11h1v1h-1zM16 12h1v1h-1zM26 12h1v1h-1zM16 13h1v1h-1zM26 13h1v1h-1zM16 14h1v1h-1zM22 14h1v1h-1zM26 14h1v1h-1zM17 15h1v1h-1zM25 15h1v1h-1zM9 16h8v1h-8zM24 16h1v1h-1zM3 17h1v1h-1zM7 17h2v1h-2zM23 17h1v1h-1zM3 18h4v1h-4zM23 18h1v1h-1zM3 19h1v1h-1zM22 19h1v1h-1zM3 20h1v1h-1zM22 20h1v1h-1zM3 21h1v1h-1zM23 21h1v1h-1zM3 22h2v1h-2zM6 22h1v1h-1zM8 22h1v1h-1zM10 22h1v1h-1zM12 22h1v1h-1zM14 22h1v1h-1zM16 22h1v1h-1zM18 22h1v1h-1zM20 22h1v1h-1zM23 22h1v1h-1zM3 23h1v1h-1zM23 23h1v1h-1zM4 24h1v1h-1zM6 24h1v1h-1zM8 24h1v1h-1zM10 24h1v1h-1zM12 24h1v1h-1zM14 24h1v1h-1zM16 24h1v1h-1zM18 24h1v1h-1zM20 24h1v1h-1zM22 24h1v1h-1zM4 25h2v1h-2zM9 25h1v1h-1zM13 25h1v1h-1zM17 25h1v1h-1zM22 25h1v1h-1zM5 26h2v1h-2zM8 26h1v1h-1zM10 26h1v1h-1zM12 26h1v1h-1zM14 26h1v1h-1zM16 26h1v1h-1zM18 26h1v1h-1zM20 26h2v1h-2zM7 27h2v1h-2zM18 27h2v1h-2zM9 28h9v1h-9z',
    },
    { name: 'beak', ink: 'M27 11h3v1h-3zM27 12h3v1h-3zM27 13h2v1h-2z' },
    { name: 'eye-open', ink: 'M22 10h2v1h-2zM22 11h2v1h-2zM22 12h2v1h-2z', paper: 'M22 10h1v1h-1z' },
    { name: 'eye-closed', ink: 'M21 11h3v1h-3z' },
    { name: 'eye-happy', ink: 'M22 11h2v1h-2zM21 12h1v1h-1zM24 12h1v1h-1z' },
    { name: 'eye-x', ink: 'M21 10h1v1h-1zM23 10h1v1h-1zM22 11h1v1h-1zM21 12h1v1h-1zM23 12h1v1h-1z' },
    {
      name: 'plate',
      paper: 'M13 20h2v1h-2zM12 21h4v1h-4zM11 22h6v1h-6zM11 23h6v1h-6zM12 24h4v1h-4zM13 25h2v1h-2z',
      ink: 'M13 19h2v1h-2zM11 20h2v1h-2zM15 20h2v1h-2zM11 21h1v1h-1zM16 21h1v1h-1zM10 22h1v1h-1zM17 22h1v1h-1zM10 23h1v1h-1zM17 23h1v1h-1zM11 24h1v1h-1zM16 24h1v1h-1zM11 25h2v1h-2zM15 25h2v1h-2zM13 26h2v1h-2zM13 22h2v1h-2zM13 23h2v1h-2z',
    },
    {
      name: 'key',
      ink: 'M13 17h2v1h-2zM13 18h2v1h-2zM13 19h2v1h-2zM13 20h2v1h-2zM13 21h2v1h-2zM13 22h2v1h-2zM12 14h4v1h-4zM12 15h4v1h-4zM12 16h4v1h-4zM12 17h4v1h-4z',
      paper: 'M13 15h1v1h-1z',
    },
  ],
};

/** El gato dormilón: una hogaza de cuerda de perfil, con la cola en alto y una llave en el costado. */
const CAT: Variant = {
  ground: [groundLine(31, 3, 29)],
  glyph: [20, 1],
  zzz: [-21, 0],
  run: 'right',
  figure: [
    solid('tail', ['.ooo..', ...Array<string>(10).fill('..oo..'), '.ooo..', 'oooo..', 'oooo..', '.ooo..'], 24, 12),
    solid('body', [
      'oo......oo............',
      'ooo....ooo............',
      ...Array<string>(5).fill('oooooooooo............'),
      'oooooooooooooooo......',
      'oooooooooooooooooo....',
      'oooooooooooooooooooo..',
      ...Array<string>(9).fill('oooooooooooooooooooooo'),
      '.oooooooooooooooooooo.',
      '..oooooooooooooooooo..',
    ], 2, 9),
    inked('detail', [[3, 10], [10, 10], [6, 14], [7, 14], [13, 16], [13, 17], [16, 16], [16, 17], [19, 17], [19, 18], [22, 19], [22, 20], [4, 25], [4, 26], [4, 27], [8, 25], [8, 26], [8, 27]]),
    inked('eye-open', [[4, 12], [5, 12], [4, 13], [5, 13], [8, 12], [9, 12], [8, 13], [9, 13]], [[4, 12], [9, 12]]),
    inked('eye-closed', [[4, 13], [5, 13], [8, 13], [9, 13]]),
    inked('eye-happy', [[3, 13], [4, 12], [5, 13], [8, 13], [9, 12], [10, 13]]),
    inked('eye-x', [[3, 12], [5, 12], [4, 13], [3, 14], [5, 14], [8, 12], [10, 12], [9, 13], [8, 14], [10, 14]]),
    { name: 'key', ...keyArt(13, 19) },
  ],
};

/** El robot de cuerda: hojalata de frente, antena, parrilla y una llave giratoria en el pecho. */
const ROBOT: Variant = {
  ground: [groundLine(31, 4, 28)],
  glyph: [24, 0],
  zzz: [-22, 0],
  run: 'left',
  figure: [
    solid('leg-l', ['.oooo', '.oooo', 'ooooo'], 10, 27),
    solid('leg-r', ['oooo.', 'oooo.', 'ooooo'], 19, 27),
    solid('body', [
      '.....oooooooooooooo.....',
      '....oooooooooooooooo....',
      ...Array<string>(5).fill('oooooooooooooooooooooooo'),
      '....oooooooooooooooo....',
      '....oooooooooooooooo....',
      '.....oooooooooooooo.....',
    ], 5, 17),
    solid('head', [
      '...ooooooooooooo...',
      '..ooooooooooooooo..',
      ...Array<string>(3).fill('ooooooooooooooooooo'),
      '..ooooooooooooooo..',
      '..ooooooooooooooo..',
      '...ooooooooooooo...',
    ], 7, 7),
    solid('antenna', ['ooo', 'ooo', '.#.', '.#.', '.#.'], 15, 2),
    inked('detail', [[13, 13], [15, 13], [18, 13], [20, 13], ...Array.from({ length: 5 }, (_, i): [number, number] => [8, 19 + i]), ...Array.from({ length: 5 }, (_, i): [number, number] => [25, 19 + i])]),
    inked('eye-open', [...rect(12, 9, 3, 3), ...rect(19, 9, 3, 3)], [[12, 9], [21, 9]]),
    inked('eye-closed', [[12, 11], [13, 11], [14, 11], [19, 11], [20, 11], [21, 11]]),
    inked('eye-happy', [[12, 11], [13, 10], [14, 11], ...mirror([[12, 11], [13, 10], [14, 11]], 33)]),
    inked('eye-x', [[12, 9], [14, 9], [13, 10], [12, 11], [14, 11], ...mirror([[12, 9], [14, 9], [13, 10], [12, 11], [14, 11]], 33)]),
    { name: 'key', ...keyArt(13, 18) },
  ],
};

/** Celdas de un rectángulo. */
function rect(x: number, y: number, w: number, h: number): Array<[number, number]> {
  return Array.from({ length: w * h }, (_, i): [number, number] => [x + (i % w), y + Math.floor(i / w)]);
}

/**
 * La llave de cuerda (7x7, centrada en su esquina superior izquierda + 3.5): una barra con aletas y un ojo de papel.
 * Es de tamaño impar para que girarla de 90 en 90 grados caiga siempre sobre la rejilla.
 *
 * @param x columna de su esquina superior izquierda.
 * @param y fila de su esquina superior izquierda.
 * @returns tinta y papel de la llave.
 */
function keyArt(x: number, y: number): { ink: string; paper: string } {
  const { paper, ink } = shape(['.......', '#.....#', '#######', '###o###', '#######', '#.....#', '.......'], x, y, false);
  return { ink, paper };
}

/** Los tres juguetes por `kind` del manifiesto. */
export const VARIANTS: Readonly<Record<string, Variant>> = {
  'manivela-pato': DUCK,
  'manivela-gato': CAT,
  'manivela-robot': ROBOT,
};

/**
 * Juguete de un `kind`; un `kind` ajeno (p. ej. de otra piel) cae en el pato.
 *
 * @param kind identificador de la figura.
 * @returns las piezas del juguete.
 */
export function variantOf(kind: string | undefined): Variant {
  return (kind && VARIANTS[kind]) || DUCK;
}

/** Zzz de la espera, en su sitio base (arriba a la derecha de la rejilla): una por cada `z`. */
export const ZZZ: readonly { name: string; ink: string }[] = [
  { name: 'z1', ink: shape(['###', '.#.', '###'], 23, 4, false).ink },
  { name: 'z2', ink: shape(['####', '..#.', '.#..', '####'], 26, 0, false).ink },
  { name: 'z3', ink: shape(['###', '.#.', '###'], 29, 4, false).ink },
];

/** Chispas del éxito: tres cruces y dos puntos. */
export const SPARKS: string = [
  shape(['.#.', '###', '.#.'], 3, 6, false).ink,
  shape(['.#.', '###', '.#.'], 27, 4, false).ink,
  dots([[6, 3], [30, 8], [1, 12]]),
].join('');

/** Rayas de velocidad del trabajo, en el lado izquierdo. */
export const SPEED: string = dots([[0, 19], [1, 19], [2, 19], [0, 22], [1, 22], [1, 25], [2, 25]]);

/** Marco de ajedrez del error: el borde de la rejilla en casillas alternas. */
export const FRAME: string = dots(
  Array.from({ length: GRID * GRID }, (_, i): [number, number] => [i % GRID, Math.floor(i / GRID)]).filter(
    ([x, y]) => (x === 0 || y === 0 || x === GRID - 1 || y === GRID - 1) && (x + y) % 2 === 0,
  ),
);

/** Símbolo de apagado (killed): un botón de encendido. */
export const OFF: string = shape(['...#...', '.#.#.#.', '#..#..#', '#.....#', '#.....#', '.#...#.', '..###..'], 0, 0, false).ink;

/** Utensilio de cada pose en una rejilla de 8x8, solo tinta: lo que el juguete «sostiene» mientras trabaja. */
export const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  search: ['.####...', '#....#..', '#....#..', '#....#..', '#....#..', '.####.#.', '.......#', '.......#'],
  edit: ['......#.', '.....###', '....###.', '...###..', '..###...', '.###....', '.##.....', '#.......'],
  shell: ['#.......', '.#......', '..#.....', '.#......', '#.......', '........', '....####', '........'],
  spawn: ['...##...', '...##...', '...##...', '.######.', '.#....#.', '##....##', '##....##', '........'],
  web: ['..####..', '.#.##.#.', '#..##..#', '########', '#..##..#', '.#.##.#.', '..####..', '........'],
  think: ['........', '........', '........', '##.##.##', '##.##.##', '........', '........', '........'],
};

/** Los tres puntos de la pose «pensar», cada uno aparte para encenderlos en cadena. */
export const THINK_DOTS: readonly string[] = [0, 3, 6].map((x) => shape(['##', '##'], x, 3, false).ink);

/**
 * Ruta de tinta de un utensilio de pose.
 *
 * @param pose nombre de la pose (`search`, `edit`, `shell`, `spawn`, `web`, `think`).
 * @returns datos de `<path>`, o cadena vacía si la pose no tiene utensilio (`ready`).
 */
export function glyphPath(pose: string): string {
  const rows = GLYPHS[pose];
  if (!rows) return '';
  return shape(pose === 'shell' ? rows.map((row, i) => (i === CURSOR_ROW ? '........' : row)) : rows, 0, 0, false).ink;
}

/** Fila del guion bajo del terminal dentro del utensilio `shell`. */
const CURSOR_ROW = 6;

/** El guion bajo del terminal, aparte del resto del utensilio para que parpadee. */
export const SHELL_CURSOR: string = shape([GLYPHS.shell[CURSOR_ROW]], 0, CURSOR_ROW, false).ink;
