/* Primitivas TUI sin efectos secundarios: gauge 1/8, sparkline y pixelart en half-blocks. */
const EIGHTHS = ' ▏▎▍▌▋▊▉█';
const SPARK = '▁▂▃▄▅▆▇█';

/** Barra de progreso con resolución de 1/8 de celda. */
export function gauge(pct, width = 14) {
  const total = (pct / 100) * width * 8;
  const full = Math.floor(total / 8);
  const part = EIGHTHS[Math.round(total - full * 8)];
  return ('█'.repeat(full) + (full < width ? part : '')).padEnd(width, '░').replace(/ /g, '░');
}

export const spark = (vals) => { const m = Math.max(...vals); return vals.map((v) => SPARK[Math.min(7, Math.round((v / m) * 7))]).join(''); };

/** Pixelart en texto: cada celda ▀ lleva dos píxeles (color de texto = arriba, fondo = abajo). */
export function halfBlocks(rows, colors) {
  const out = [];
  for (let y = 0; y < rows.length; y += 2) {
    let line = '';
    for (let x = 0; x < rows[y].length; x++) {
      const top = colors[rows[y][x]], bot = colors[rows[y + 1]?.[x]];
      if (!top && !bot) line += ' ';
      else if (top && bot) line += `<span style="color:${top};background:${bot}">▀</span>`;
      else if (top) line += `<span style="color:${top}">▀</span>`;
      else line += `<span style="color:${bot}">▄</span>`;
    }
    out.push(line);
  }
  return out.join('\n');
}
