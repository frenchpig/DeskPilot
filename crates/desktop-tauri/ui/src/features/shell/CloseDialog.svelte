<script lang="ts">
  import { connection, rt, sessions } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { deleteSession, finishSession } from './session-actions.ts';

  let { session }: { session: string } = $props();

  const current = $derived(sessions.list.find((s) => s.id === session));
  const ended = $derived(current?.status === 'ended');
  const canDelete = $derived(connection.status.features.includes('conversation_delete_v1'));
  let closing = $state(false);
  let error = $state<string | null>(null);
  let deleting = $state(false);
  let confirmation = $state('');

  /** La eliminación se limita a conversaciones detenidas y exige escribir el nombre mostrado. */
  async function erase(): Promise<void> {
    if (closing || confirmation !== current?.label) return;
    closing = true;
    error = null;
    const ok = await deleteSession(session);
    closing = false;
    if (ok) dialogs.close();
    else error = rt().actions.lastError ?? 'No se pudo eliminar. Puedes reintentar.';
  }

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

<Dialog name="close" title="Cerrar «{current?.label ?? 'sesión'}»" width={500} onclose={() => { if (!closing) dialogs.close(); }} focus={ended ? '#close-hide' : '#close-finish'}>
  <p class="cl__text"><strong>Ocultar la pestaña</strong> solo la quita de este cliente: la sesión sigue en el servicio y puedes volver a abrirla desde el árbol.</p>
  {#if !ended}
    <p class="cl__text"><strong>Cerrar sesión</strong> detiene al agente y la quita del árbol y de las pestañas. Puedes consultar o eliminar su historial desde «Conversaciones».</p>
  {/if}
  {#if error}<p role="alert" class="cl__text">{error}</p>{/if}
  {#if ended && !canDelete}<p class="cl__text">Actualiza el servicio de DeskPilot para eliminar conversaciones definitivamente.</p>{/if}
  {#if deleting}
    <p class="cl__text">Se eliminarán el historial, la cola y los datos de esta conversación guardados por DeskPilot. No se puede deshacer. Los archivos del proyecto y el historial independiente del proveedor se conservan.</p>
    <label>Escribe «{current?.label}» para confirmar<input class="field" aria-label="Confirmar eliminación" bind:value={confirmation} autocomplete="off" /></label>
  {/if}
  {#snippet footer()}
    <button class="btn" type="button" disabled={closing} onclick={() => dialogs.close()}>Cancelar</button>
    <button id="close-hide" class="btn" type="button" disabled={closing} onclick={hide}>Ocultar pestaña</button>
    {#if !ended}<button id="close-finish" class="btn btn--danger" type="button" disabled={closing || !connection.online} onclick={() => void finish()}>{closing ? 'Cerrando…' : 'Cerrar sesión'}</button>{/if}
    {#if ended}
      {#if deleting}<button class="btn btn--danger" type="button" disabled={closing || !connection.online || confirmation !== current?.label} onclick={() => void erase()}>{closing ? 'Eliminando…' : 'Eliminar definitivamente'}</button>
      {:else}<button class="btn btn--danger" type="button" disabled={!connection.online || !canDelete} onclick={() => (deleting = true)}>Eliminar de DeskPilot…</button>{/if}
    {/if}
  {/snippet}
</Dialog>

<style>
  @layer components {
    .cl__text { font-size: var(--fs-2); color: var(--fg-muted); max-width: 60ch; }
    .cl__text strong { color: var(--fg); }
  }
</style>
