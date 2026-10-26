<script lang="ts">
  import { sessions } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { quitApp } from './session-actions.ts';

  const live = $derived(sessions.list.filter((s) => s.status !== 'ended').length);

  async function quit(): Promise<void> {
    dialogs.close();
    await quitApp();
  }
</script>

<Dialog title="Salir de Agent Team" width={460} onclose={() => dialogs.close()} focus="#quit-ok">
  <p class="qt__text">
    Salir desconecta este cliente. {live === 0 ? 'No hay sesiones activas.' : `Las ${live === 1 ? 'sesión activa sigue' : `${live} sesiones activas siguen`} en el servicio y las retomas al volver.`}
  </p>
  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.close()}>Cancelar</button>
    <button id="quit-ok" class="btn btn--primary" type="button" onclick={() => void quit()}>Salir</button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .qt__text { font-size: var(--fs-2); color: var(--fg-muted); max-width: 60ch; }
  }
</style>
