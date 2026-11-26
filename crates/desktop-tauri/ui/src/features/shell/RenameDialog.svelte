<script lang="ts">
  import { sessions } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { renameSession } from './session-actions.ts';

  let { session }: { session: string } = $props();

  const current = $derived(sessions.list.find((s) => s.id === session));
  let label = $state(sessions.list.find((s) => s.id === session)?.label ?? '');
  let busy = $state(false);

  async function submit(): Promise<void> {
    if (!label.trim() || busy) return;
    busy = true;
    const ok = await renameSession(session, label);
    busy = false;
    if (ok) dialogs.close();
  }
</script>

<Dialog name="rename" title="Renombrar sesión" subtitle={current?.cwd} width={440} onclose={() => dialogs.close()} focus="#rename-input">
  <form onsubmit={(e) => { e.preventDefault(); void submit(); }}>
    <label class="rn">
      <span class="rn__label">Nombre</span>
      <input id="rename-input" class="field" bind:value={label} maxlength="120" autocomplete="off" spellcheck="false" />
    </label>
    <button class="sr-only" type="submit" tabindex="-1">Guardar</button>
  </form>
  {#snippet footer()}
    <button class="btn" type="button" onclick={() => dialogs.close()}>Cancelar</button>
    <button class="btn btn--primary" type="button" disabled={busy || !label.trim()} onclick={() => void submit()}>Guardar <span class="kbd">Enter</span></button>
  {/snippet}
</Dialog>

<style>
  @layer components {
    .rn { display: grid; gap: 4px; }
    .rn__label { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
  }
</style>
