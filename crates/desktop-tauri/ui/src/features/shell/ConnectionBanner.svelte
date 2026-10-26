<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import { connection, palette, rt } from '../../lib/stores/index.ts';

  const banner = $derived(connection.banner);
  /** Volver a comprobar el servicio solo tiene sentido con el puente real (el simulado no tiene servicio que actualizar). */
  const canRecheck = $derived(connection.status.transport !== 'mock');
  let busy = $state(false);

  /** Reconecta con el servicio por si ya se actualizó mientras la app estaba abierta. */
  async function recheck(): Promise<void> {
    busy = true;
    try {
      await rt().ipc.call('link_reconnect');
    } catch (e) {
      palette.say(toIpcError(e).message);
    } finally {
      busy = false;
    }
  }
</script>

{#if banner}
  <div class="conn" data-tone={banner.tone} role="status">
    <p class="conn__text">{banner.text}</p>
    {#if banner.detail}
      <details class="conn__more">
        <summary>Qué falta y qué hacer</summary>
        <p>{banner.detail}</p>
        {#if canRecheck}
          <button class="btn" type="button" disabled={busy} onclick={() => void recheck()}><ArrowClockwise size={14} aria-hidden="true" />Comprobar de nuevo</button>
        {/if}
      </details>
    {/if}
  </div>
{/if}

<style>
  @layer components {
    .conn { flex: none; display: grid; gap: var(--space-1); padding: 6px var(--space-4); font-size: var(--fs-1); color: var(--fg-muted); border-bottom: 1px solid var(--line); }
    .conn[data-tone='warn'] { color: var(--warn); }
    .conn[data-tone='danger'] { color: var(--danger); }
    .conn[data-tone='info'] { color: var(--info); }
    .conn__more { color: var(--fg-muted); }
    .conn__more summary { cursor: pointer; width: max-content; color: inherit; text-decoration: underline; text-underline-offset: 2px; }
    .conn__more[open] { display: grid; gap: var(--space-2); justify-items: start; padding-bottom: var(--space-1); }
  }
</style>
