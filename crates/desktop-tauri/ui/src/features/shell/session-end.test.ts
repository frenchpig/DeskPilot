import { describe, expect, it } from 'vitest';
import type { EndReason } from '../../lib/types.ts';
import { confirmedPhase, endText, endTone, isFailure, isSilent, markOf, silentText } from './session-end.ts';

const REASONS: EndReason[] = [
  'agent_exit_ok', 'agent_crash', 'service_shutdown', 'service_restart', 'system_suspend', 'user_interrupt', 'user_closed', 'resume_failed', 'hibernated', 'unknown',
];

describe('gravedad del fin', () => {
  it('solo agent_crash y resume_failed son fallos', () => {
    expect(REASONS.filter((r) => isFailure(r))).toEqual(['agent_crash', 'resume_failed']);
    expect(REASONS.map(endTone)).toEqual(['calm', 'fail', 'calm', 'calm', 'calm', 'calm', 'calm', 'fail', 'calm', 'calm']);
  });

  it('sin motivo (null o servicio antiguo) no es fallo', () => {
    expect(isFailure(null)).toBe(false);
    expect(isFailure(undefined)).toBe(false);
    expect(endTone(null)).toBe('calm');
  });
});

describe('texto del fin', () => {
  it('cada motivo tiene su frase en español', () => {
    expect(endText('interrupted', { end_reason: 'service_shutdown' })).toBe('Cortada al cerrar la app');
    expect(endText('interrupted', { end_reason: 'service_restart' })).toBe('Reinicio del servicio');
    expect(endText('interrupted', { end_reason: 'system_suspend' })).toBe('Cortada al suspender el equipo');
    expect(endText('interrupted', { end_reason: 'resume_failed' })).toBe('No se pudo reanudar');
    expect(REASONS.every((r) => (endText('interrupted', { end_reason: r }) ?? '').length > 0)).toBe(true);
  });

  it('un fallo del agente añade el código o la señal del detalle', () => {
    expect(endText('interrupted', { end_reason: 'agent_crash', end_detail: 'código 1: salió' })).toBe('El agente falló (código 1)');
    expect(endText('interrupted', { end_reason: 'agent_crash', end_detail: 'señal SIGKILL' })).toBe('El agente falló (señal SIGKILL)');
    expect(endText('interrupted', { end_reason: 'agent_crash', end_detail: 'exit code 2' })).toBe('El agente falló (código 2)');
    expect(endText('interrupted', { end_reason: 'agent_crash', end_detail: 'algo raro' })).toBe('El agente falló');
    expect(endText('interrupted', { end_reason: 'agent_crash' })).toBe('El agente falló');
  });

  it('sin motivo se mantiene el texto genérico y las sesiones vivas no tienen texto de fin', () => {
    expect(endText('interrupted', {})).toBe('Interrumpida');
    expect(endText('ended', { end_reason: null })).toBe('Terminada');
    expect(endText('busy', { end_reason: 'agent_crash' })).toBeNull();
    expect(endText('idle', {})).toBeNull();
  });
});

describe('silencio', () => {
  it('solo una sesión ocupada con silent_since está en silencio', () => {
    expect(isSilent('busy', 1_700_000_000_000)).toBe(true);
    expect(isSilent('busy', null)).toBe(false);
    expect(isSilent('busy', undefined)).toBe(false);
    expect(isSilent('idle', 1_700_000_000_000)).toBe(false);
    expect(isSilent('unknown', 1_700_000_000_000)).toBe(false);
  });

  it('dice desde qué hora, con dos cifras', () => {
    const at = new Date(2026, 10, 18, 9, 5).getTime();
    expect(silentText(at)).toBe('Sin respuesta desde 09:05');
  });
});

describe('marca de estado', () => {
  it('una sesión cortada al cerrar la app es una pausa, sin marca de error', () => {
    const view = markOf('interrupted', { end_reason: 'service_shutdown' });
    expect(view).toMatchObject({ s: 'starting', tone: 'paused', text: 'Cortada al cerrar la app' });
  });

  it('solo un fallo real usa la marca de error y lleva el detalle como título', () => {
    const view = markOf('interrupted', { end_reason: 'agent_crash', end_detail: 'código 1' });
    expect(view).toMatchObject({ s: 'interrupted', tone: 'fail', title: 'código 1' });
    expect(markOf('interrupted', { end_reason: 'resume_failed' }).tone).toBe('fail');
  });

  it('una sesión dormida se ve en pausa discreta, con su aclaración y sin error', () => {
    const view = markOf('interrupted', { end_reason: 'hibernated' });
    expect(view).toMatchObject({ s: 'starting', tone: 'paused', text: 'Dormida' });
    expect(view.title).toContain('Se reanuda sola');
    expect(endText('interrupted', { end_reason: 'hibernated' })).toBe('Dormida');
  });

  it('interrumpida sin motivo se ve en pausa, no como error', () => {
    expect(markOf('interrupted', {})).toMatchObject({ s: 'starting', tone: 'paused', text: 'Interrumpida' });
  });

  it('una sesión terminada conserva su estado y sin enlace queda sin confirmar', () => {
    expect(markOf('ended', { end_reason: 'agent_exit_ok' })).toMatchObject({ s: 'ended', tone: null, text: 'Terminó con normalidad' });
    expect(markOf('unknown', {})).toMatchObject({ s: 'starting', tone: 'unknown' });
  });

  it('ocupada y en silencio dice desde cuándo; con respuesta no cambia', () => {
    const at = new Date(2026, 10, 18, 14, 32).getTime();
    expect(markOf('busy', { silent_since: at })).toMatchObject({ s: 'waiting', tone: 'silent', text: 'Sin respuesta desde 14:32' });
    expect(markOf('busy', { silent_since: null })).toEqual({ s: 'busy', tone: null, text: null, title: null });
  });
});

describe('fase confirmada', () => {
  it('con el enlace caído lo vivo pasa a unknown y lo ya terminado no cambia', () => {
    expect(confirmedPhase('busy', false)).toBe('unknown');
    expect(confirmedPhase('waiting', false)).toBe('unknown');
    expect(confirmedPhase('starting', false)).toBe('unknown');
    expect(confirmedPhase('idle', false)).toBe('idle');
    expect(confirmedPhase('interrupted', false)).toBe('interrupted');
    expect(confirmedPhase('ended', false)).toBe('ended');
  });

  it('con enlace no cambia nada', () => {
    expect(confirmedPhase('busy', true)).toBe('busy');
  });
});
