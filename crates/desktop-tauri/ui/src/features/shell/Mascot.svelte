<script lang="ts">
  import type { Component } from 'svelte';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import type { FigureProps, MascotKind } from './mascot.ts';

  /**
   * La mascota de la piel activa, con el mismo estado y la misma pose en todas partes (pie del árbol, chat y cabecera):
   * terminal VT100 (CRT) y robot (TUI) en ASCII; gota (Aero) y orbe (Glass) en SVG. Las figuras se cargan bajo demanda:
   * no pesan en el JS inicial.
   */
  let { mood, pose = null, size = 'md' }: Omit<FigureProps, 'kind'> = $props();

  const ascii = (): Promise<Component<FigureProps>> => import('./AsciiMascot.svelte').then((m) => m.default);
  const LOADERS: Readonly<Record<MascotKind, () => Promise<Component<FigureProps>>>> = {
    terminal: ascii,
    robot: ascii,
    drop: () => import('./AeroMascot.svelte').then((m) => m.default),
    orb: () => import('./GlassMascot.svelte').then((m) => m.default),
  };

  const kind = $derived(themeById(prefs.skin).mascot);
</script>

{#await LOADERS[kind]() then Figure}<Figure {kind} {mood} {pose} {size} />{/await}
