import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_STUB_SEED, createServiceStub } from '../../mocks/service-stub.ts';
import {
  SECTIONS, applyLabel, groupBySection, parseApply, parsePreview, parseSaved, parseSettingFields, searchFields, splitSet,
} from './catalog.ts';

const service = createServiceStub(DEFAULT_STUB_SEED);
const fields = parseSettingFields((service.handlers.settings_get({}) as { fields: unknown[] }).fields);

describe('catalogo de ajustes', () => {
  it('las secciones reflejan SECTIONS de src/settings/catalog.rs', () => {
    const source = readFileSync(new URL('../../../../../../src/settings/catalog.rs', import.meta.url), 'utf8');
    const block = /pub const SECTIONS:[^=]*=\s*\[([\s\S]*?)\];/.exec(source)?.[1] ?? '';
    const rust = [...block.matchAll(/\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)/g)].map((m) => [m[1], m[2]]);
    expect(rust.length).toBeGreaterThan(0);
    expect(SECTIONS.map(([id, label]) => [id, label])).toEqual(rust);
  });

  it('las opciones del servicio simulado existen en el catálogo de Rust', () => {
    const source = readFileSync(new URL('../../../../../../src/settings/catalog.rs', import.meta.url), 'utf8');
    for (const f of fields) {
      const named = source.includes(`"${f.key}"`);
      expect(named, `${f.id} no está en catalog.rs`).toBe(true);
    }
  });

  it('interpreta los campos con tipo, valores cerrados y momento de aplicación', () => {
    const mode = fields.find((f) => f.id === 'claude.permission_mode');
    expect(mode).toMatchObject({ kind: 'choice', apply: 'new_sessions', modified: false });
    expect(mode?.choices).toContain('plan');
    expect(fields.find((f) => f.id === 'claude.max_sessions')?.kind).toBe('integer');
    expect(fields.find((f) => f.id === 'cursor.model')?.modified).toBe(true);
  });

  it('descarta lo mal formado y tolera un servicio sin tipo', () => {
    const parsed = parseSettingFields([null, 3, { section: 'ui' }, { section: 'ui', key: 'compact', value: 'auto', apply: 'se aplica al momento' }, { section: 'ui', key: 'x', value: 4, kind: 'raro', choices: ['a', 7] }]);
    expect(parsed.map((f) => f.id)).toEqual(['ui.compact', 'ui.x']);
    expect(parsed[0]).toMatchObject({ kind: null, choices: [], help: '', modified: false, apply: 'live' });
    expect(parsed[1]).toMatchObject({ value: '4', kind: null, choices: ['a'] });
  });

  it('agrupa en el orden del catálogo y deja al final las secciones desconocidas', () => {
    const groups = groupBySection([...fields.slice().reverse(), ...parseSettingFields([{ section: 'extra', key: 'k', value: '1' }])]);
    expect(groups.map((g) => g.id)).toEqual(['sessions', 'claude', 'codex', 'cursor', 'ui', 'layout', 'theme', 'keys', 'extra']);
    expect(groups.find((g) => g.id === 'claude')?.label).toBe('Claude');
    expect(groupBySection([])).toEqual([]);
  });

  it('busca por nombre, guiones bajos y ayuda sin tildes', () => {
    expect(searchFields(fields, 'max sessions').map((f) => f.id)).toEqual(['claude.max_sessions']);
    expect(searchFields(fields, 'protecciones')).toEqual([]);
    expect(searchFields(fields, 'ORQUESTADOR').map((f) => f.id)).toEqual(['sessions.orchestrator']);
    expect(searchFields(fields, 'sandbox').map((f) => f.id)).toEqual(['codex.sandbox']);
    expect(searchFields(fields, '')).toHaveLength(fields.length);
  });

  it('valida las respuestas de vista previa y guardado', () => {
    expect(parsePreview({ revision: 'r', risk: 'x', apply: 'vale para las sesiones nuevas' })).toEqual({ revision: 'r', risk: 'x', apply: 'new_sessions' });
    expect(parsePreview({ revision: 'r', risk: null })).toEqual({ revision: 'r', risk: null, apply: 'live' });
    expect(() => parsePreview({})).toThrow(/vista previa/);
    expect(parseSaved({ saved: true, revision: 'r2' })).toEqual({ revision: 'r2' });
    expect(() => parseSaved({ saved: false, revision: 'r2' })).toThrow(/guardado/);
  });

  it('traduce el momento de aplicación', () => {
    expect(parseApply('vale para las sesiones nuevas')).toBe('new_sessions');
    expect(parseApply('otra cosa')).toBe('live');
    expect(applyLabel('live')).toBe('Se aplica al momento');
    expect(applyLabel('new_sessions')).toBe('Vale para las sesiones nuevas');
  });

  it('splitSet separa por comas y recorta', () => {
    expect(splitSet(' plan, default ,, auto')).toEqual(['plan', 'default', 'auto']);
    expect(splitSet('')).toEqual([]);
  });
});
