import { describe, expect, it } from 'vitest';
import { FIVE_HOURS_SECS, WEEK_SECS } from './calc.ts';
import { contextPct, limitRows, limitsNote, minuteSecs, resolveLimits, weekAlert, WEEK_ALERT_PCT } from './limits.ts';

const NOW = 1_000_000;
const week = (utilization: number, resetsIn = WEEK_SECS / 2) => ({ utilization, resets_at: NOW + resetsIn });
const five = (utilization: number, resetsIn = FIVE_HOURS_SECS / 2) => ({ utilization, resets_at: NOW + resetsIn });

describe('resolveLimits', () => {
  it('prefiere los límites de los paneles de la sesión', () => {
    const rate = { five_hour: five(0.2), seven_day: week(0.5) };
    const account = { five_hour: five(0.9), seven_day: week(0.9) };
    expect(resolveLimits(rate, account)).toEqual({ five: rate.five_hour, week: rate.seven_day });
  });

  it('sin paneles usa la lectura de la cuenta; sin nada, ambas nulas', () => {
    const account = { five_hour: five(0.9) };
    expect(resolveLimits(null, account)).toEqual({ five: account.five_hour, week: null });
    expect(resolveLimits(undefined, undefined)).toEqual({ five: null, week: null });
    expect(resolveLimits(null, null)).toEqual({ five: null, week: null });
  });
});

describe('minuteSecs', () => {
  it('redondea el reloj al minuto en segundos', () => {
    expect(minuteSecs(125_999)).toBe(120);
    expect(minuteSecs(60_000)).toBe(60);
    expect(minuteSecs(0)).toBe(0);
  });
});

describe('limitRows y limitsNote', () => {
  it('pone la semana antes que la ventana de 5 h', () => {
    const limits = { five: five(0.1), week: week(0.4) };
    expect(limitRows(limits, NOW).map((r) => r.key)).toEqual(['week', 'five']);
    expect(limitsNote(limits, limitRows(limits, NOW))).toBe('');
  });

  it('omite una ventana ya reiniciada y lo explica', () => {
    const limits = { five: five(0.1, -1), week: null };
    const rows = limitRows(limits, NOW);
    expect(rows).toEqual([]);
    expect(limitsNote(limits, rows)).toBe('La ventana se reinició: llega con el próximo mensaje.');
  });

  it('sin ventanas avisa de que no hay lectura y no inventa filas', () => {
    const limits = { five: null, week: null };
    expect(limitRows(limits, NOW)).toEqual([]);
    expect(limitsNote(limits, [])).toBe('Aún no hay lectura de límites para este agente.');
  });

  it('una sola ventana deja solo su fila', () => {
    expect(limitRows({ five: five(0.3), week: null }, NOW).map((r) => r.key)).toEqual(['five']);
  });
});

describe('weekAlert', () => {
  it('avisa con la semana al 82 %', () => {
    expect(weekAlert({ five: null, week: week(0.82) }, NOW)).toBe(82);
  });

  it('no avisa en el umbral exacto ni por debajo', () => {
    expect(weekAlert({ five: null, week: week(WEEK_ALERT_PCT / 100) }, NOW)).toBeNull();
    expect(weekAlert({ five: null, week: week(0.5) }, NOW)).toBeNull();
  });

  it('ignora la ventana de 5 h, la semana ausente y la semana ya reiniciada', () => {
    expect(weekAlert({ five: five(0.99), week: null }, NOW)).toBeNull();
    expect(weekAlert({ five: null, week: week(0.95, -5) }, NOW)).toBeNull();
  });

  it('admite otro umbral', () => {
    expect(weekAlert({ five: null, week: week(0.6) }, NOW, 50)).toBe(60);
  });
});

describe('contextPct', () => {
  it('calcula el porcentaje y lo topa en 100', () => {
    expect(contextPct(50_000, 200_000)).toBe(25);
    expect(contextPct(300_000, 200_000)).toBe(100);
  });

  it('sin ventana (0, negativa o no finita) no hay porcentaje', () => {
    expect(contextPct(50_000, 0)).toBeNull();
    expect(contextPct(50_000, -1)).toBeNull();
    expect(contextPct(50_000, Number.NaN)).toBeNull();
  });

  it('tokens inválidos cuentan como 0', () => {
    expect(contextPct(Number.NaN, 200_000)).toBe(0);
    expect(contextPct(-5, 200_000)).toBe(0);
  });
});
