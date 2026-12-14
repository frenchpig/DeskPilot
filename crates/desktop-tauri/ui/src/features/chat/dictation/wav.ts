/** Codificación del audio dictado: WAV PCM de 16 bits, mono, 16 kHz (el formato que pide el motor). */

export const SAMPLE_RATE = 16_000;
const HEADER_BYTES = 44;
const BASE64_CHUNK = 0x8000;

/**
 * Codifica muestras en coma flotante (−1…1) como WAV PCM de 16 bits y mono.
 * @param samples audio mono ya remuestreado a `SAMPLE_RATE`.
 * @returns bytes del archivo WAV completo.
 */
export function encodeWav(samples: Float32Array): Uint8Array {
  const dataBytes = samples.length * 2;
  const out = new DataView(new ArrayBuffer(HEADER_BYTES + dataBytes));
  const tag = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) out.setUint8(at + i, text.charCodeAt(i));
  };
  tag(0, 'RIFF');
  out.setUint32(4, 36 + dataBytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, SAMPLE_RATE, true);
  out.setUint32(28, SAMPLE_RATE * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  tag(36, 'data');
  out.setUint32(40, dataBytes, true);
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    out.setInt16(HEADER_BYTES + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  });
  return new Uint8Array(out.buffer);
}

/** Convierte bytes a base64 por tramos (`btoa` con un solo `apply` revienta la pila con audios largos). */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_CHUNK));
  }
  return btoa(binary);
}

/**
 * Inserta lo dictado en el texto, sustituyendo la selección y separando con un espacio si hace falta.
 * @param text contenido actual del compositor.
 * @param start inicio de la selección (o del cursor).
 * @param end fin de la selección.
 * @param spoken texto transcrito.
 * @returns texto nuevo y posición del cursor tras lo insertado.
 */
export function insertSpoken(text: string, start: number, end: number, spoken: string): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before !== '' && !/\s$/.test(before) ? ' ' : '';
  const inserted = `${lead}${spoken}`;
  return { text: `${before}${inserted}${after}`, caret: before.length + inserted.length };
}
