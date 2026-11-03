import { describe, expect, it } from 'vitest';
import { MASCOT_FULL_MIN_PX, MASCOT_SMALL_MIN_PX, footMascotSize } from './layout.ts';

describe('footMascotSize', () => {
  it('conserva el tamaño completo con holgura', () => {
    expect(footMascotSize(MASCOT_FULL_MIN_PX)).toBe('md');
    expect(footMascotSize(1080)).toBe('md');
  });

  it('encoge en alturas medias', () => {
    expect(footMascotSize(MASCOT_FULL_MIN_PX - 1)).toBe('sm');
    expect(footMascotSize(MASCOT_SMALL_MIN_PX)).toBe('sm');
  });

  it('se oculta en ventanas bajas', () => {
    expect(footMascotSize(MASCOT_SMALL_MIN_PX - 1)).toBe('none');
    expect(footMascotSize(620)).toBe('none');
    expect(footMascotSize(0)).toBe('none');
  });
});
