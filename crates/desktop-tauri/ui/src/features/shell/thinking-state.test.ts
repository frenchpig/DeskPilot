import { describe, expect, it } from 'vitest';
import type { MascotPose, MascotState } from './mascot.ts';
import { THINKING_OF, THINKING_OF_POSE, thinkingState } from './thinking-state.ts';

describe('estado Neo del Thinking Orb', () => {
  it('cada ánimo tiene un estado de neo.wiwo.me', () => {
    const moods: MascotState[] = ['idle', 'waiting', 'running', 'ok', 'error', 'killed'];
    expect(moods.map((m) => THINKING_OF[m])).toEqual(['idle', 'listening', 'thinking', 'success', 'error', 'retry']);
  });

  it('sin pose manda el ánimo; trabajando con pose manda la herramienta', () => {
    expect(thinkingState('idle')).toBe('idle');
    expect(thinkingState('waiting', 'shell')).toBe('listening');
    expect(thinkingState('running')).toBe('thinking');
    expect(thinkingState('running', 'ready')).toBe('thinking');
    expect(thinkingState('ok', 'edit')).toBe('success');
    expect(thinkingState('error')).toBe('error');
    expect(thinkingState('killed')).toBe('retry');
  });

  it('las poses de herramienta se leen en el orbe, no como utensilio', () => {
    const poses: MascotPose[] = ['think', 'search', 'web', 'edit', 'shell', 'spawn', 'ready'];
    expect(poses.map((p) => thinkingState('running', p))).toEqual([
      'thinking', 'listening', 'listening', 'generating', 'generating', 'routing', 'thinking',
    ]);
    expect(THINKING_OF_POSE.spawn).toBe('routing');
  });
});
