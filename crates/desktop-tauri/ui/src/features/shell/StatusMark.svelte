<script lang="ts">
  import { themeById } from '../../lib/theme/registry.ts';
  import { prefs } from '../../lib/stores/prefs.svelte.ts';
  import type { SessionStatus } from '../../lib/types.ts';
  import { agentsText } from '../chat/activity.ts';

  /**
   * Estado de una sesión. `compact` (pestañas y árbol) lo reduce a una marca: ocupado se ve como una fila de puntos que
   * se enciende en secuencia y, si hay subagentes, un contador «×N» que hace un pequeño pop al cambiar.
   */
  let { status, compact = false, agents = 0 }: { status: SessionStatus; compact?: boolean; agents?: number } = $props();

  const voice = $derived(themeById(prefs.skin).voice);
  const busy = $derived(status === 'busy');
  /** Texto de estado con la voz de la piel; la marca de color nunca es la única señal. */
  const text = $derived(
    busy ? (agents > 0 ? `${voice.live} · ${agentsText(agents)}` : voice.live)
    : status === 'waiting' ? voice.waiting
    : status === 'idle' ? voice.idle
    : status === 'interrupted' ? 'Interrumpida'
    : status === 'ended' ? 'Terminada'
    : 'Iniciando',
  );
</script>

<span class="status" data-s={status} data-compact={compact} title={compact ? text : undefined}>
  {#if busy && compact}
    <span class="status__dots" aria-hidden="true"><i></i><i></i><i></i></span>
  {:else}
    <span class="status__mark" aria-hidden="true"></span>
  {/if}
  <span class="status__text" class:sr-only={compact}>{text}</span>
  {#if busy && compact && agents > 0}
    {#key agents}<span class="status__agents num pop" aria-hidden="true">×{agents}</span>{/key}
  {/if}
</span>
