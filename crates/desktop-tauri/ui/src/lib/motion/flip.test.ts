import { describe, expect, it } from 'vitest';
import { baseDurationMs } from './flip.ts';

const styles = (vars: Record<string, string>) => ({ getPropertyValue: (name: string) => vars[name] ?? '' });

describe('baseDurationMs', () => {
  it('multiplica la duración base por el factor del nivel de movimiento', () => {
    expect(baseDurationMs(styles({ '--dur-base-ms': '200', '--ms': '1' }))).toBe(200);
    expect(baseDurationMs(styles({ '--dur-base-ms': ' 200 ', '--ms': '0.6' }))).toBeCloseTo(120);
  });

  it('sin movimiento o con valores que no son números no anima', () => {
    expect(baseDurationMs(styles({ '--dur-base-ms': '200', '--ms': '0' }))).toBe(0);
    expect(baseDurationMs(styles({}))).toBe(0);
    expect(baseDurationMs(styles({ '--dur-base-ms': 'calc(200 * 1ms)', '--ms': '1' }))).toBe(0);
    expect(baseDurationMs(styles({ '--dur-base-ms': 'x', '--ms': '1' }))).toBe(0);
  });
});
