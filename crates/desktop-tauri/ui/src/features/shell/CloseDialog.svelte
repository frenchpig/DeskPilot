<script lang="ts">
  import { connection, rt, sessions } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { finishSession } from './session-actions.ts';

  let { session }: { session: string } = $props();

  const current = $derived(sessions.list.find((s) => s.id === session));
  const ended = $derived(current?.status === 'ended');
  let closing = $state(false);
  let error = $state<string | null>(null);

  function hide(): void {
    sessions.close(session);
    dialogs.close();
  }

  /** Cierra la sesión del diálogo una sola vez; conserva el diálogo y muestra el error si el servicio la rechaza. */
  async function finish(): Promise<void> {
    if (closing) return;
    closing = true;
    error = null;
    const ok = await finishSession(session);
    closing = false;
    if (ok) dialogs.close();
    else error = rt().actions.lastError ?? 'No se pudo cerrar la sesión. Inténtalo de nuevo.';
  }
</script>

<Dialog title="Cerrar «{current?.label ?? 'sesión'}»" width={500} onclose={() => { if (!closing) dialogs.close(); }} focus="#close-finish">
  <p class="cl__text"><strong>Ocultar la pestaña</strong> solo la quita de este cliente: la sesión sigue en el servicio y puedes volver a abrirla desde el árbol.</p>
  {#if !ended}
    <p class="cl__text"><strong>Cerrar sesión</strong> detiene al agente y la quita del árbol y de las pestañas. El historial del agente se conserva en «Sesiones anteriores».</p>
  {/if}
  {#if error}<p role="alert" class="cl__text">{error}</p>{/if}
  {#snippet footer()}
    <button class="btn" type="button" disabled={closing} onclick={() => dialogs.close()}>Cancelar</button>
    <button id="close-hide" class="btn" type="button" disabled={closing} onclick={hide}>Ocultar pestaña</button>
    {#if !ended}<button id="close-finish" class="btn btn--danger" type="button" disabled={closing || !connection.online} onclick={() => void finish()}>{closing ? 'Cerrando…' : 'Cerrar sesión'}</button>{/if}
  {/snippet}
</Dialog>

<style>
  @layer components {
    .cl__text { font-size: var(--fs-2); color: var(--fg-muted); max-width: 60ch; }
    .cl__text strong { color: var(--fg); }
  }
</style>
