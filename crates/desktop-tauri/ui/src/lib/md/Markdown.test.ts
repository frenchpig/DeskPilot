// @vitest-environment happy-dom
import { SvelteMap } from 'svelte/reactivity';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import type { Block } from './ast.ts';
import Markdown from './Markdown.svelte';
import { setRemoteMarkdown } from './provider.ts';

let mounted: object | null = null;

afterEach(() => {
  if (mounted) void unmount(mounted);
  mounted = null;
  document.body.replaceChildren();
  setRemoteMarkdown(null);
});

it('muestra solo la fuente actual mientras espera al núcleo y descarta respuestas tardías', async () => {
  const pending = new Map<string, (blocks: Block[]) => void>();
  setRemoteMarkdown((text) => new Promise((resolve) => pending.set(text, resolve)));
  const sources = new SvelteMap([['source', 'Sesión A']]);
  const target = document.body.appendChild(document.createElement('div'));
  mounted = mount(Markdown, { target, props: { get source() { return sources.get('source') ?? ''; } } });
  flushSync();

  pending.get('Sesión A')?.([{ t: 'p', c: [{ t: 'text', v: 'Remoto A' }] }]);
  await vi.waitFor(() => expect(target.textContent).toContain('Remoto A'));

  sources.set('source', 'Sesión B');
  flushSync();
  expect(pending.has('Sesión B')).toBe(true);
  expect(target.textContent).toContain('Sesión B');
  expect(target.textContent).not.toContain('Remoto A');

  sources.set('source', 'Sesión C');
  flushSync();
  expect(pending.has('Sesión C')).toBe(true);
  pending.get('Sesión B')?.([{ t: 'p', c: [{ t: 'text', v: 'Remoto B' }] }]);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  flushSync();
  expect(target.textContent).toContain('Sesión C');
  expect(target.textContent).not.toContain('Remoto B');

  pending.get('Sesión C')?.([{ t: 'p', c: [{ t: 'text', v: 'Remoto C' }] }]);
  await vi.waitFor(() => expect(target.textContent).toContain('Remoto C'));
});
