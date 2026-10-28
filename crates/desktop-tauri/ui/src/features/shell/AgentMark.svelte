<script lang="ts">
  import type { AgentKind } from '../../lib/types.ts';

  /**
   * Marca dibujada de cada backend: asterisco de seis puntas (Claude), folio doblado (Codex) y cursor de texto (Cursor).
   * El trazo usa `currentColor` para heredar el color de la piel y de la fila seleccionada.
   */
  let { agent, size = 12 }: { agent: AgentKind; size?: number } = $props();
</script>

<svg class="agent-mark" data-agent={agent} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
  {#if agent === 'claude'}
    <path fill="currentColor" d="M8 1.2 8.95 6.05 13.8 5.2 10.1 8 13.8 10.8 8.95 9.95 8 14.8 7.05 9.95 2.2 10.8 5.9 8 2.2 5.2 7.05 6.05Z" />
  {:else if agent === 'codex'}
    <path fill="currentColor" d="M4.2 2.4h6.1L13.2 5v8.6H4.2Zm5.4.9v2.3h2.5Zm-4 3.4h6.4v1H5.6Zm0 2.2h6.4v1H5.6Zm0 2.2h4.4v1H5.6Z" />
  {:else}
    <path fill="currentColor" d="M4.1 1.6 12.6 8l-5.1.2 1.8 5.7-2.1.7-1.8-5.6-2.5 2.3Z" />
  {/if}
</svg>
