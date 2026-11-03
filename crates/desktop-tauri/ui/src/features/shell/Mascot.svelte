<script lang="ts">
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import { mascotChoice } from './mascot-choice.svelte.ts';
  import { mascotKind, mascotOf } from './mascot-choice.ts';
  import type { FigureProps } from './mascot.ts';

  /**
   * La mascota de la piel activa, con el mismo estado y la misma pose en todas partes (pie del árbol, chat y cabecera).
   * El componente de cada figura lo declara el manifiesto de la piel y se carga bajo demanda. `kind` fuerza una figura
   * concreta (la vista previa de Apariencia).
   */
  let { kind: forced, mood, pose = null, size = 'md' }: FigureProps = $props();

  const kind = $derived(forced ?? mascotKind(prefs.skin, themeById(prefs.skin).mascot, mascotChoice.picks));
</script>

{#await mascotOf(prefs.skin, kind).load() then Figure}<Figure.default {kind} {mood} {pose} {size} />{/await}
