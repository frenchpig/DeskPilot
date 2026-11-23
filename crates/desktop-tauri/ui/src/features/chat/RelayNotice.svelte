<script lang="ts">
  import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
  import { cancelRelay } from './actions.ts';
  import { relayNotice } from './relay.ts';

  /**
   * Aviso del relevo automático de la sesión activa: cuenta atrás con «Cancelar relevo» durante la gracia,
   * «preparando el traspaso» mientras se escribe y el motivo si falla. En reposo no ocupa sitio.
   */
  interface Props { relay: RelayInfo | null | undefined }
  let { relay }: Props = $props();

  /** Reloj del aviso (ms); solo corre mientras hay una cuenta atrás. */
  let nowMs = $state(Date.now());
  const notice = $derived(relayNotice(relay, nowMs));

  $effect(() => {
    if (relay?.state !== 'armed') return;
    nowMs = Date.now();
    const timer = setInterval(() => (nowMs = Date.now()), 1000);
    return () => clearInterval(timer);
  });
</script>

{#if notice}
  <div class="relay pop" data-role="toast" data-tone={notice.tone} role={notice.tone === 'danger' ? 'alert' : 'status'}>
    <span class="relay__text">↻ {notice.text}</span>
    {#if notice.cancelable}<button class="btn" type="button" onclick={() => void cancelRelay()}>Cancelar relevo</button>{/if}
  </div>
{/if}

<style>
  @layer components {
    .relay { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin: 0 var(--space-3) var(--space-2); padding: var(--space-2) var(--space-3); font-size: var(--fs-2); color: var(--fg); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--accent); border-radius: var(--pane-radius); }
    .relay[data-tone='danger'] { color: var(--danger); border-color: var(--danger); }
    .relay__text { min-width: 0; overflow-wrap: anywhere; }
  }
</style>
