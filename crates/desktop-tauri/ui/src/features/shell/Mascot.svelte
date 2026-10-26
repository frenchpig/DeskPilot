<script lang="ts">
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import type { MascotPose, MascotSize, MascotState } from './mascot.ts';

  /**
   * La mascota de la piel activa, con el mismo estado y la misma pose en todas partes (pie del árbol, chat y cabecera):
   * terminal VT100 (CRT) y robot (TUI) en ASCII; gota (Aero) y orbe (Glass) en SVG, cargadas bajo demanda.
   */
  interface Props { mood: MascotState; pose?: MascotPose | null; size?: MascotSize }
  let { mood, pose = null, size = 'md' }: Props = $props();

  const kind = $derived(themeById(prefs.skin).mascot);
  /** Las figuras se cargan bajo demanda: no pesan en el JS inicial. */
  const ascii = $derived(kind === 'terminal' || kind === 'robot' ? import('./AsciiMascot.svelte').then((m) => m.default) : null);
  const svg = $derived(
    kind === 'drop' ? import('./AeroMascot.svelte').then((m) => m.default)
    : kind === 'orb' ? import('./GlassMascot.svelte').then((m) => m.default)
    : null,
  );
</script>

{#if (kind === 'terminal' || kind === 'robot') && ascii}
  {#await ascii then Figure}<Figure {kind} {mood} {pose} mini={size === 'xs'} />{/await}
{:else if svg}
  {#await svg then Figure}<Figure {mood} {pose} {size} />{/await}
{/if}
