<script lang="ts">
  import type { Component } from 'svelte';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import { mascotChoice } from './mascot-choice.svelte.ts';
  import { mascotKind } from './mascot-choice.ts';
  import type { FigureProps, MascotKind } from './mascot.ts';

  /**
   * La mascota de la piel activa, con el mismo estado y la misma pose en todas partes (pie del árbol, chat y cabecera):
   * terminal VT100 (CRT) y robot (TUI) en ASCII; orbe (Glass) en SVG; en Aero, la que se elija entre monitor CRT, pinza
   * asistente y gota. Las figuras se cargan bajo demanda: ninguna pesa en el JS inicial y solo se descarga la que se ve.
   * `kind` fuerza una figura concreta (la vista previa de Apariencia).
   */
  let { kind: forced, mood, pose = null, size = 'md' }: FigureProps = $props();

  const ascii = (): Promise<Component<FigureProps>> => import('./AsciiMascot.svelte').then((m) => m.default);
  const LOADERS: Readonly<Record<MascotKind, () => Promise<Component<FigureProps>>>> = {
    terminal: ascii,
    robot: ascii,
    drop: () => import('./AeroMascot.svelte').then((m) => m.default),
    orb: () => import('./GlassMascot.svelte').then((m) => m.default),
    monitor: () => import('./MonitorMascot.svelte').then((m) => m.default),
    clip: () => import('./ClipMascot.svelte').then((m) => m.default),
  };

  const kind = $derived(forced ?? mascotKind(prefs.skin, themeById(prefs.skin).mascot, mascotChoice.aero));
</script>

{#await LOADERS[kind]() then Figure}<Figure {kind} {mood} {pose} {size} />{/await}
