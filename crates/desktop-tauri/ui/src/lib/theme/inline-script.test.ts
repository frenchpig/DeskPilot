/** El script anti-destello de index.html debe resolver piel y movimiento igual que el motor TS. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { effectiveMotion, parseMotion } from '../motion/engine.ts';
import { parseSkin } from './registry.ts';

const html = readFileSync(resolve(import.meta.dirname, '../../../index.html'), 'utf8');
const script = /<script data-anti-flash>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';

function run(stored: unknown, search: string, reduced: boolean, storageThrows = false) {
  const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
  runInNewContext(script, {
    document: { documentElement: root },
    localStorage: { getItem: () => { if (storageThrows) throw new Error('bloqueado'); return stored === undefined ? null : JSON.stringify(stored); } },
    URLSearchParams,
    location: { search },
    matchMedia: () => ({ matches: reduced }),
  });
  return { skin: root.dataset.skin, motion: root.dataset.motion, scheme: root.style.colorScheme };
}

describe('script anti-destello', () => {
  it('existe en index.html y va antes del módulo', () => {
    expect(script).toContain('atc.prefs');
    expect(html.indexOf('data-anti-flash')).toBeLessThan(html.indexOf('type="module"'));
  });

  it('el hash CSP documentado en el README coincide con el script', () => {
    const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
    const readme = readFileSync(resolve(import.meta.dirname, '../../../README.md'), 'utf8');
    expect(readme, 'actualiza el hash del README (node scripts/csp-hash.mjs)').toContain(hash);
  });

  const cases: [unknown, string, boolean][] = [
    [undefined, '', false],
    [{ skin: 'glass', motion: 'subtle' }, '', false],
    [{ skin: 'aero', motion: 'full' }, '', true],
    [{ skin: 'nope', motion: 'x' }, '', false],
    [{ skin: 'tui' }, '?skin=aero&motion=none', false],
  ];

  for (const [stored, search, reduced] of cases) {
    it(`coincide con el motor: ${JSON.stringify(stored)} ${search} reducido=${reduced}`, () => {
      const q = new URLSearchParams(search);
      const s = (stored ?? {}) as { skin?: string; motion?: string };
      const skin = parseSkin(q.get('skin') ?? s.skin);
      const motion = effectiveMotion(parseMotion(q.get('motion') ?? s.motion), reduced);
      expect(run(stored, search, reduced)).toEqual({ skin, motion, scheme: skin === 'aero' || skin === 'glass' ? 'light' : 'dark' });
    });
  }

  it('con almacenamiento bloqueado cae a valores seguros', () => {
    expect(run(undefined, '', false, true)).toMatchObject({ skin: 'crt', motion: 'full' });
  });
});
