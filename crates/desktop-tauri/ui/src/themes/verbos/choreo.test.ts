import { describe, expect, it } from 'vitest';
import { enteredError, flashSteps } from './choreo.ts';
import { MOTION } from './motion.config.ts';
import { SCENE_OF } from './scene.ts';

describe('coreografía de verbos', () => {
  it('el naufragio solo salta al entrar en error, no mientras dura', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'vacio')).toBe(false);
  });

  it('el marco rojo parpadea en cortes secos: enciende y apaga cada parpadeo', () => {
    const { blinks, on, off } = MOTION.flash;
    const steps = flashSteps(blinks, on, off);
    expect(steps).toHaveLength(blinks * 2);
    expect(steps[0]).toEqual({ at: 0, to: 1 });
    expect(steps[1]).toEqual({ at: on, to: 0 });
    expect(steps.at(-1)).toEqual({ at: (blinks - 1) * (on + off) + on, to: 0 });
    expect(flashSteps(0, on, off)).toEqual([]);
  });

  it('cada estado de sesión tiene su escena', () => {
    expect(SCENE_OF.trabajando).toBe('mar');
    expect(SCENE_OF.permiso).toBe('taberna');
    expect(SCENE_OF.vacio).toBe('puerto');
    expect(SCENE_OF.error).toBe('naufragio');
  });
});
