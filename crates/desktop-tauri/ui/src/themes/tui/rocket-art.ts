/**
 * Dibujos de lienzo del Ship it TUI (el tren `sl`): tablero de salidas tmux por fase, tira ASCII de la D51 que cruza
 * el panel inferior, bocanadas de humo de `sl`, cajas de carga con su extensión, ventanillas con pasajero, placas,
 * bocadillo «Help!» y diálogos en vídeo inverso. Todo monocromo (blanco sobre negro o transparente): el color lo pone
 * el material, como en el resto del Mundo TUI.
 */

/** Orden de las fases en el atlas del tablero. */
export const PHASES = ['preparing', 'checking', 'deploying', 'success', 'failure', 'unconfirmed'] as const;
/** Tamaño de cada casilla del atlas del tablero (px). */
export const BOARD_PX = { w: 512, h: 184 } as const;
/** Lienzo de la tira ASCII y fracción horizontal visible a la vez en el panel. */
export const STRIP_PX = { w: 1024, h: 168 } as const;
export const STRIP_VIEW = 0.62;
/** Rótulos de las cajas de carga (una textura por rótulo). */
export const CRATE_TAGS = ['tar', '.rs', '{}', 'bin'] as const;
/** Bocanadas de `sl`: densas al salir de la chimenea, huecas y ralas al disiparse. */
export const SMOKE_FULL = ['(@@@@)', '(@@@)', '(@@)', '@@', '@', '.'] as const;
export const SMOKE_HOLLOW = ['(    )', '(   )', '(  )', '()', 'O', '.'] as const;
/** Vapor de los cilindros. */
export const STEAM = ['~~~', '~~', '~', '-'] as const;

/** Cuatro líneas de texto y ventana tmux activa de cada fase. */
const BOARD: Record<(typeof PHASES)[number], { lines: string[]; win: number }> = {
  preparing: { lines: ['TRAIN DEST     CARGO', 'D51   prod-01  release', '$ tar cvf release.tar .', '> loading cargo_'], win: 0 },
  checking: { lines: ['$ make check', '[ok] build  [ok] lint', '[..] tests  [..] axles', '> inspecting cars_'], win: 1 },
  deploying: { lines: ['$ sl --to prod-01', 'boiler [########--] 210', 'track  typing ahead ...', '> departing_'], win: 2 },
  success: { lines: ['$ sl --to prod-01', '[ OK ] departed 12:00', 'arrived prod-01  exit 0', '> shipped :)'], win: 2 },
  failure: { lines: ['$ sl -a', '[FAIL] derailed km 1.3', 'Segmentation fault', '> core dumped'], win: 2 },
  unconfirmed: { lines: ['$ sl --to prod-01', '[ ?? ] no signal from', 'prod-01: awaiting ack', '> confirm? [y/n]_'], win: 2 },
};
const WINDOWS = ['0:cargo', '1:check', '2:sl'];

/** La D51 de `sl` con su ténder (sl.h), tal cual la dibuja la terminal. */
const D51 = [
  '      ====        ________                ___________                                 ',
  '  _D _|  |_______/        \\__I_I_____===__|_________|                                 ',
  '   |(_)---  |   H\\________/ |   |        =|___ ___|      _________________            ',
  '   /     |  |   H  |  |     |   |         ||_| |_||     _|                \\_____A     ',
  '  |      |  |   H  |__--------------------| [___] |   =|                        |     ',
  '  | ________|___H__/__|_____/[][]~\\_______|       |   -|                        |     ',
  '  |/ |   |-----------I_____I [][] []  D   |=======|____|________________________|_    ',
  '__/ =| o |=-~~\\  /~~\\  /~~\\  /~~\\ ____Y___________|__|__________________________|_    ',
  ' |/-=|___|=    ||    ||    ||    |_____/~\\___/          |_D__D__D_|  |_D__D__D_|      ',
  '  \\_/      \\O=====O=====O=====O_/      \\_/               \\_/   \\_/    \\_/   \\_/       ',
];

/**
 * Atlas del tablero de salidas: una casilla por fase con barra de título en vídeo inverso, cuatro líneas y la línea
 * de estado de tmux con la ventana activa marcada con `*`.
 *
 * @param g contexto 2D de `BOARD_PX.w` × 6·`BOARD_PX.h` px.
 */
export function drawBoard(g: CanvasRenderingContext2D): void {
  const { w, h } = BOARD_PX;
  g.textBaseline = 'middle';
  PHASES.forEach((phase, i) => {
    const y = i * h;
    const { lines, win } = BOARD[phase];
    g.fillStyle = '#000';
    g.fillRect(0, y, w, h);
    g.fillStyle = '#fff';
    g.fillRect(0, y, w, 30);
    g.fillStyle = '#000';
    g.font = 'bold 20px monospace';
    g.fillText(' DEPARTURES', 4, y + 16);
    g.fillText('localhost -> prod ', w - 236, y + 16);
    g.font = 'bold 23px monospace';
    lines.forEach((text, r) => {
      g.fillStyle = r === 3 ? '#fff' : r === 0 ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.86)';
      g.fillText(text, 12, y + 50 + r * 30);
    });
    drawTmuxStatus(g, y + h - 30, w, win);
  });
}

/**
 * Línea de estado de tmux: sesión entre corchetes, ventanas (la activa en vídeo inverso) y hostname a la derecha.
 *
 * @param g contexto 2D.
 * @param y borde superior de la línea.
 * @param w ancho.
 * @param win índice de la ventana activa.
 */
function drawTmuxStatus(g: CanvasRenderingContext2D, y: number, w: number, win: number): void {
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.fillRect(0, y, w, 30);
  g.font = 'bold 19px monospace';
  g.fillStyle = '#fff';
  g.fillText('[ship]', 6, y + 16);
  let x = 82;
  WINDOWS.forEach((name, i) => {
    const label = `${name}${i === win ? '*' : ' '}`;
    const lw = g.measureText(label).width + 10;
    if (i === win) {
      g.fillStyle = '#fff';
      g.fillRect(x - 5, y + 2, lw, 26);
      g.fillStyle = '#000';
    } else g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText(label, x, y + 16);
    x += lw + 6;
  });
  g.fillStyle = '#fff';
  g.fillText('"localhost"', w - 132, y + 16);
}

/**
 * Tira con la D51 ASCII de `sl` a la izquierda y vía libre a la derecha; repetible en horizontal para que cruce el
 * panel inferior del tablero.
 *
 * @param g contexto 2D de `STRIP_PX`.
 */
export function drawStrip(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#000';
  g.fillRect(0, 0, STRIP_PX.w, STRIP_PX.h);
  g.font = 'bold 13px monospace';
  g.textBaseline = 'top';
  g.fillStyle = '#fff';
  D51.forEach((line, r) => g.fillText(line, 8, 4 + r * 16));
}

/**
 * Bocanada de texto centrada (humo `(@@)` o vapor `~~`) sobre transparente.
 *
 * @param g contexto 2D de 128 × 64 px.
 * @param text glifos de la bocanada.
 */
export function drawPuff(g: CanvasRenderingContext2D, text: string): void {
  g.fillStyle = '#fff';
  g.font = `bold ${text.length > 4 ? 30 : 40}px monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 34);
}

/**
 * Cara de una caja de carga: marco doble de caja, esquinas y la extensión del artefacto en el centro.
 *
 * @param g contexto 2D de 64 × 64 px.
 * @param tag rótulo.
 */
export function drawCrate(g: CanvasRenderingContext2D, tag: string): void {
  g.fillStyle = '#5a5a5a';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.strokeRect(3, 3, 58, 58);
  g.lineWidth = 2;
  g.strokeRect(9, 9, 46, 46);
  g.fillStyle = '#fff';
  for (const [x, y] of [[3, 3], [55, 3], [3, 55], [55, 55]]) g.fillRect(x, y, 6, 6);
  g.font = 'bold 22px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(tag, 32, 33);
}

/**
 * Ventanilla iluminada del coche de viajeros con la silueta de un pasajero.
 *
 * @param g contexto 2D de 64 × 64 px.
 */
export function drawWindow(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(6, 6, 52, 52);
  g.fillStyle = '#000';
  g.fillRect(24, 18, 16, 16);
  g.fillRect(16, 38, 32, 20);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(6, 30, 52, 2);
}

/**
 * Placa con texto en vídeo inverso (número de la locomotora, rótulo del coche, letrero de la estación).
 *
 * @param g contexto 2D de `w` × `h` px.
 * @param text texto.
 * @param w ancho.
 * @param h alto.
 */
export function drawPlate(g: CanvasRenderingContext2D, text: string, w: number, h: number): void {
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#000';
  g.fillRect(4, 4, w - 8, h - 8);
  g.fillStyle = '#fff';
  g.font = `bold ${Math.round(h * 0.56)}px monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
}

/**
 * Bocadillo de texto de caja con cola (los pasajeros de `sl -a` piden ayuda; las casillas `[ok]` de la revisión).
 *
 * @param g contexto 2D de 128 × 64 px.
 * @param text texto.
 */
export function drawBubble(g: CanvasRenderingContext2D, text: string): void {
  g.fillStyle = '#fff';
  g.fillRect(4, 4, 120, 42);
  g.fillRect(52, 46, 12, 8);
  g.fillRect(52, 54, 6, 6);
  g.fillStyle = '#000';
  g.font = 'bold 28px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 26);
}

/**
 * Diálogo flotante en vídeo inverso con marco de caja doble (`[ OK ] shipped`, `[FAIL] core dumped`…).
 *
 * @param g contexto 2D de 512 × 64 px.
 * @param tag etiqueta entre corchetes.
 * @param msg mensaje.
 */
export function drawDialog(g: CanvasRenderingContext2D, tag: string, msg: string): void {
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 64);
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.strokeRect(3, 3, 506, 58);
  g.strokeRect(10, 10, 492, 44);
  g.fillStyle = '#fff';
  g.fillRect(18, 16, 112, 32);
  g.font = 'bold 26px monospace';
  g.textBaseline = 'middle';
  g.fillStyle = '#000';
  g.fillText(tag, 24, 33);
  g.fillStyle = '#fff';
  g.fillText(msg, 146, 33);
}
