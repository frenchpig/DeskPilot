<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import { toIpcError } from '../../lib/ipc/client.ts';
  import { connection, palette, rt } from '../../lib/stores/index.ts';
  import { RESTART_COPY, restartService } from '../../lib/stores/service-restart.ts';

  const banner = $derived(connection.banner);
  /** Sin conexión (o reconectando) siempre se ofrece «Reintentar»; con un servicio antiguo, «Comprobar de nuevo». */
  const retry = $derived(!connection.restartInProgress && (connection.status.state === 'offline' || connection.status.state === 'reconnecting'));
  let busy = $state(false);
  /** Reiniciar corta turnos si el servicio no responde: se pide confirmación antes. */
  let confirming = $state(false);
  let restarting = $state(false);

  /** Reinicia el servicio (cierre ordenado y, si no responde, por la fuerza). */
  async function restart(): Promise<void> {
    confirming = false;
    restarting = true;
    try {
      await restartService({ call: () => rt().ipc.call('service_restart', { drain_s: null }), say: (text) => palette.say(text) });
    } finally {
      restarting = false;
    }
  }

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
  <div class="conn" data-region="conn" data-role="banner" data-tone={banner.tone} data-service={connection.service.phase} role="status" aria-live="polite">
    <p class="conn__text">{banner.text}
      {#if retry}<button class="btn conn__retry" type="button" disabled={busy} onclick={() => void recheck()}><ArrowClockwise size={14} aria-hidden="true" />Reintentar</button>{/if}
    </p>
    {#if restarting}
      <p class="conn__confirm">{RESTART_COPY.working}</p>
    {:else if connection.canRestart}
      {#if confirming}
        <div class="conn__confirm" role="group" aria-label={RESTART_COPY.action}>
          <p>{RESTART_COPY.confirm}</p>
          <button class="btn conn__retry" type="button" onclick={() => void restart()}>{RESTART_COPY.confirmAction}</button>
          <button class="btn conn__retry" type="button" onclick={() => (confirming = false)}>{RESTART_COPY.cancel}</button>
        </div>
      {:else}
        <button class="btn conn__retry conn__restart" type="button" onclick={() => (confirming = true)}>{RESTART_COPY.action}</button>
      {/if}
    {/if}
    {#if banner.detail}
      <details class="conn__more">
        <summary>Qué falta y qué hacer</summary>
        <p>{banner.detail}</p>
        <button class="btn" type="button" disabled={busy} onclick={() => void recheck()}><ArrowClockwise size={14} aria-hidden="true" />Comprobar de nuevo</button>
      </details>
    {/if}
  </div>
{/if}

<style>
  @layer components {
    /* Fila propia del grid de `.shell` (área `conn`): sin aviso no se pinta y la fila mide 0. */
    .conn { grid-area: conn; display: grid; gap: var(--space-1); padding: 6px var(--space-4); font-size: var(--fs-1); color: var(--fg-muted); background: var(--surface-1); border-bottom: 1px solid var(--line); }
    .conn[data-tone='warn'] { color: var(--warn); }
    .conn[data-tone='danger'] { color: var(--danger); }
    .conn[data-tone='info'] { color: var(--info); }
    .conn:not([data-service='normal']) { animation: enter-fade var(--dur-base) var(--ease-enter); }
    @media (prefers-reduced-motion: reduce) {
      .conn:not([data-service='normal']) { animation: none; }
    }
    .conn__text { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-3); }
    .conn__retry { height: 24px; padding-inline: var(--space-2); }
    .conn__restart { justify-self: start; }
    .conn__confirm { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-3); }
    .conn__more { color: var(--fg-muted); }
    .conn__more summary { cursor: pointer; width: max-content; color: inherit; text-decoration: underline; text-underline-offset: 2px; }
    .conn__more[open] { display: grid; gap: var(--space-2); justify-items: start; padding-bottom: var(--space-1); }
  }
</style>
