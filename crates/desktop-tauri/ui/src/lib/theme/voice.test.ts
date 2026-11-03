/** Resolución de prefijo de herramienta, etiqueta de ánimo y ticker, con y sin voz propia. */
import { describe, expect, it } from 'vitest';
import { NEUTRAL_VOICE } from './detail.svelte.ts';
import type { ThemeVoice } from './types.ts';
import { moodLabelOf, tickerOf, toolPrefixOf } from './voice.ts';

const themed: ThemeVoice = {
  ...NEUTRAL_VOICE,
  toolPrefix: { running: 'Tirada', ok: '★ ', error: 'Check fallido' },
  moodLabels: { running: 'Atando cabos', error: 'Check fallido' },
  ticker: { idle: 'Silencio de comisaría.' },
};

describe('toolPrefixOf', () => {
  it('sin voz propia no añade nada', () => {
    expect(toolPrefixOf(NEUTRAL_VOICE, 'Running')).toBe('');
    expect(toolPrefixOf(NEUTRAL_VOICE, 'Done')).toBe('');
    expect(toolPrefixOf(NEUTRAL_VOICE, 'Failed')).toBe('');
  });

  it('mapea Running/Done/Failed a running/ok/error y recorta espacios', () => {
    expect(toolPrefixOf(themed, 'Running')).toBe('Tirada');
    expect(toolPrefixOf(themed, 'Done')).toBe('★');
    expect(toolPrefixOf(themed, 'Failed')).toBe('Check fallido');
  });

  it('un resultado sin prefijo en una voz parcial queda vacío', () => {
    expect(toolPrefixOf({ ...NEUTRAL_VOICE, toolPrefix: { ok: 'Éxito' } }, 'Failed')).toBe('');
  });
});

describe('moodLabelOf', () => {
  it('sin voz propia o sin ese estado devuelve vacío', () => {
    expect(moodLabelOf(NEUTRAL_VOICE, 'running')).toBe('');
    expect(moodLabelOf(themed, 'idle')).toBe('');
  });

  it('devuelve la etiqueta del estado', () => {
    expect(moodLabelOf(themed, 'running')).toBe('Atando cabos');
    expect(moodLabelOf(themed, 'error')).toBe('Check fallido');
  });
});

describe('tickerOf', () => {
  it('sin ticker devuelve vacío', () => {
    expect(tickerOf(NEUTRAL_VOICE, 'idle')).toBe('');
    expect(tickerOf(themed, 'running')).toBe('');
  });

  it('devuelve la línea del estado', () => {
    expect(tickerOf(themed, 'idle')).toBe('Silencio de comisaría.');
  });
});
