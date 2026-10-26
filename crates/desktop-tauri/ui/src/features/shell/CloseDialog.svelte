<script lang="ts">
  import { sessions } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { finishSession } from './session-actions.ts';

  let { session }: { session: string } = $props();

  const current = $derived(sessions.list.find((s) => s.id === session));
  const ended = $derived(current?.status === 'ended');

  function hide(): void {
    sessions.close(session);
    dialogs.close();
  }

  async function finish(): Promise<void> {
    if (await finishSession(session)) dialogs.close();
  }
</script>

<Dialog title="Cerrar «{current?.label ?? 'sesión'}»" width={500} onclose={() => dialogs.close()} focus="#close-hide">
  <p class="cl__text"><strong>Ocultar la pestaña</strong> solo la quita de este cliente: la sesión sigue en el servicio y puedes volver a abrirla desde el árbol.</p>
  {#if !ended}
    <p class="cl__text"><strong>Finalizar la sesión</strong> detiene al agente en el servicio; otros clientes también la verán terminada.</p>
  {/if}
  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.close()}>Cancelar</button>
    {#if !ended}<button class="btn btn--danger" type="button" onclick={() => void finish()}>Finalizar sesión</button>{/if}
    <button id="close-hide" class="btn btn--primary" type="button" onclick={hide}>Ocultar pestaña</button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .cl__text { font-size: var(--fs-2); color: var(--fg-muted); max-width: 60ch; }
    .cl__text strong { color: var(--fg); }
  }
</style>
