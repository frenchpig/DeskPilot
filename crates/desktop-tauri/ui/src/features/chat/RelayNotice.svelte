<script lang="ts">
  import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
  import { cancelRelay, relaySession } from './actions.ts';
  import { relayNotice } from './relay.ts';

  /**
   * Aviso del relevo de la sesión activa: cuenta atrás con «Quedarme aquí» durante la gracia, «preparando el
   * traspaso» mientras se escribe, el motivo con «Reintentar» y «Descartar» si falla, y la nota de que ya se relevó.
   * La región de estado siempre está montada para que lectores de pantalla anuncien sus cambios; la cuenta atrás
   * visible se oculta de ellos y se anuncia un texto fijo.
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

<div data-role="relay-live" role="status" aria-live={notice?.tone === 'danger' ? 'assertive' : 'polite'} aria-busy={notice?.busy ? 'true' : undefined}>
  {#if notice}
    <span class="sr-only">{notice.announce}</span>
    <div class="relay pop" data-role="toast" data-tone={notice.tone}>
      <span class="relay__text" aria-hidden="true">↻ {notice.text}</span>
      <span class="relay__acts">
        {#if notice.cancelable}<button class="btn" type="button" onclick={() => void cancelRelay()}>Quedarme aquí</button>{/if}
        {#if notice.retryable}<button class="btn" type="button" onclick={() => void relaySession()}>Reintentar</button>{/if}
        {#if notice.dismissable}<button class="btn" type="button" onclick={() => void cancelRelay()}>Descartar</button>{/if}
      </span>
    </div>
  {/if}
</div>

<style>
  @layer components {
    .relay { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin: 0 var(--space-3) var(--space-2); padding: var(--space-2) var(--space-3); font-size: var(--fs-2); color: var(--fg); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--accent); border-radius: var(--pane-radius); }
    .relay[data-tone='danger'] { color: var(--danger); border-color: var(--danger); }
    .relay__text { min-width: 0; overflow-wrap: anywhere; }
    .relay__acts { display: flex; flex: none; gap: var(--space-2); }
  }
</style>
