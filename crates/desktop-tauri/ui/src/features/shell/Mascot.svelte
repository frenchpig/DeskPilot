<script lang="ts">
  import type { Component } from 'svelte';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import { mascotChoice } from './mascot-choice.svelte.ts';
  import { mascotKind } from './mascot-choice.ts';
  import type { FigureProps, MascotKind } from './mascot.ts';

  /**
   * La mascota de la piel activa, con el mismo estado y la misma pose en todas partes (pie del árbol, chat y cabecera).
   * Cada piel ofrece al menos tres figuras; se cargan bajo demanda. `kind` fuerza una figura concreta (la vista previa
   * de Apariencia).
   */
  let { kind: forced, mood, pose = null, size = 'md' }: FigureProps = $props();

  const ascii = (): Promise<Component<FigureProps>> => import('./AsciiMascot.svelte').then((m) => m.default);
  const glass = (): Promise<Component<FigureProps>> => import('./GlassMascot.svelte').then((m) => m.default);
  const LOADERS: Readonly<Record<MascotKind, () => Promise<Component<FigureProps>>>> = {
    terminal: ascii,
    robot: ascii,
    owl: ascii,
    cassette: ascii,
    drop: () => import('./AeroMascot.svelte').then((m) => m.default),
    orb: glass,
    prism: glass,
    lens: glass,
    monitor: () => import('./MonitorMascot.svelte').then((m) => m.default),
    clip: () => import('./ClipMascot.svelte').then((m) => m.default),
  };

  const kind = $derived(forced ?? mascotKind(prefs.skin, themeById(prefs.skin).mascot, mascotChoice.picks));
</script>

{#await LOADERS[kind]() then Figure}<Figure {kind} {mood} {pose} {size} />{/await}
