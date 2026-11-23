<script lang="ts">
  import { sessions } from '../../lib/stores/index.ts';
  import { workingCount } from './close-guard.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { quitApp } from './session-actions.ts';

  const live = $derived(sessions.list.filter((s) => s.status !== 'ended').length);
  const working = $derived(workingCount(sessions.list));

  async function quit(): Promise<void> {
    dialogs.close();
    await quitApp();
  }
</script>

<Dialog name="quit" title="Salir de DeskPilot" width={460} onclose={() => dialogs.close()} focus="#quit-ok">
  <p class="qt__text">
    Salir desconecta este cliente. {live === 0 ? 'No hay sesiones activas.' : `Las ${live === 1 ? 'sesión activa sigue' : `${live} sesiones activas siguen`} en el servicio y las retomas al volver.`}
  </p>
  {#if working > 0}
    <p class="qt__text qt__warn" role="alert">
      {working === 1 ? 'Hay 1 sesión trabajando' : `Hay ${working} sesiones trabajando`}. El servicio sigue en marcha sin esta ventana, pero lo que esté a medias puede quedar interrumpido si el servicio se detiene o se reinicia; lo retomas desde su pestaña.
    </p>
  {/if}
  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.close()}>Cancelar</button>
    <button id="quit-ok" class="btn btn--primary" type="button" onclick={() => void quit()}>Salir</button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .qt__text { font-size: var(--fs-2); color: var(--fg-muted); max-width: 60ch; }
    .qt__warn { margin-top: var(--space-2); color: var(--warn); }
  }
</style>
