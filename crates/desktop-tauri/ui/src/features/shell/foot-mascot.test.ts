import { describe, expect, it } from 'vitest';
import { footMascotSize } from './foot-mascot.ts';

describe('footMascotSize', () => {
  it('encoge la mascota en ventanas bajas sin quitarla', () => {
    expect(footMascotSize(900)).toBe('md');
    expect(footMascotSize(780)).toBe('md');
    expect(footMascotSize(700)).toBe('sm');
    expect(footMascotSize(640)).toBe('sm');
    expect(footMascotSize(639)).toBe('xs');
  });
});
