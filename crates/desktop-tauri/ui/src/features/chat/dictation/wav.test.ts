import { describe, expect, it } from 'vitest';
import { encodeWav, insertSpoken, SAMPLE_RATE, toBase64 } from './wav.ts';

describe('encodeWav', () => {
  it('escribe una cabecera WAV PCM mono de 16 bits a 16 kHz', () => {
    const bytes = encodeWav(new Float32Array([0, 1, -1, 2]));
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.subarray(8, 16))).toBe('WAVEfmt ');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(SAMPLE_RATE);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(8);
    expect(bytes.length).toBe(44 + 8);
  });

  it('satura las muestras fuera de rango y acepta audio vacío', () => {
    const view = new DataView(encodeWav(new Float32Array([1, -1, 2, -2])).buffer);
    expect([44, 46, 48, 50].map((at) => view.getInt16(at, true))).toEqual([32767, -32768, 32767, -32768]);
    expect(encodeWav(new Float32Array(0)).length).toBe(44);
  });
});

describe('toBase64', () => {
  it('coincide con btoa y soporta audios largos sin desbordar la pila', () => {
    expect(toBase64(new Uint8Array([104, 111, 108, 97]))).toBe('aG9sYQ==');
    const long = new Uint8Array(SAMPLE_RATE * 2 * 60).fill(7);
    expect(atob(toBase64(long)).length).toBe(long.length);
  });
});

describe('insertSpoken', () => {
  it('añade un espacio de separación solo cuando hace falta', () => {
    expect(insertSpoken('', 0, 0, 'hola')).toEqual({ text: 'hola', caret: 4 });
    expect(insertSpoken('hola', 4, 4, 'mundo')).toEqual({ text: 'hola mundo', caret: 10 });
    expect(insertSpoken('hola ', 5, 5, 'mundo').text).toBe('hola mundo');
    expect(insertSpoken('hola\n', 5, 5, 'mundo').text).toBe('hola\nmundo');
  });

  it('sustituye la selección y conserva el resto', () => {
    expect(insertSpoken('uno dos tres', 4, 7, 'cuatro')).toEqual({ text: 'uno cuatro tres', caret: 10 });
  });
});
