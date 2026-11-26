<script lang="ts">
  import Pause from 'phosphor-svelte/lib/Pause';
  import Play from 'phosphor-svelte/lib/Play';
  import X from 'phosphor-svelte/lib/X';
  import { extras } from './extras.svelte.ts';
  import { rt, connection } from '../../lib/stores/index.ts';
  import type { SessionCommand } from '../../lib/ipc/types.ts';

  let { session }: { session: string } = $props();

  const queue = $derived(extras.of(session).queue);
  const uncertain = $derived(queue.items.some((i) => i.uncertain));
  const editable = $derived(connection.status.features.includes('queue_edit_v1'));
  let editing = $state<string | null>(null);
  let text = $state('');
  let busy = $state(false);
  let error = $state('');

  /** Ejecuta sobre la sesión capturada; conserva el editor si el servicio rechaza el cambio. */
  async function change(command: SessionCommand): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    try {
      if (await rt().actions.run(command)) editing = null;
      else error = rt().actions.lastError ?? 'No se pudo actualizar la cola.';
    } finally { busy = false; }
  }
</script>

{#if queue.items.length > 0 || queue.paused}
  <section class="queue" data-role="queue" aria-label="Cola de mensajes">
    <header class="queue__head">
      <h3 class="queue__title">En cola <span class="num">({queue.items.length})</span></h3>
      {#if queue.paused}<span class="chip" data-tone="warn">En pausa</span>{/if}
      {#if uncertain}<span class="chip" data-tone="danger">Revisa la entrega dudosa</span>{/if}
      <span class="queue__grow"></span>
      {#if queue.paused}
        <button class="btn" type="button" disabled={busy || !connection.online} title={uncertain ? 'Descarta o revisa el mensaje dudoso antes de reanudar' : 'Reanudar la entrega'} onclick={() => void change({ type: 'resume_queue', data: { session } })}><Play size={14} weight="fill" aria-hidden="true" />Reanudar</button>
      {:else}
        <button class="btn" type="button" disabled={busy || !connection.online} onclick={() => void change({ type: 'pause_queue', data: { session } })}><Pause size={14} weight="fill" aria-hidden="true" />Pausar</button>
      {/if}
    </header>
    {#if error}<p role="alert">{error}</p>{/if}
    {#if connection.draining}<p class="queue__hint">El servicio se está reiniciando: tus mensajes siguen en cola y se entregarán al volver.</p>{/if}
    {#if !editable}<p class="queue__hint">Actualiza el servicio de DeskPilot para editar y reordenar la cola.</p>
    {:else if !queue.paused}<p class="queue__hint">Pausa la cola para editar o cambiar el orden antes del envío.</p>{/if}
    <ol class="queue__list">
      {#each queue.items as item, i (item.id)}
        <li class="queue__item" data-role="row" data-uncertain={item.uncertain}>
          <span class="queue__n num" aria-hidden="true">{i + 1}</span>
          <span class="queue__text" data-role="t" title={item.text}>{item.text || '(solo adjuntos)'}</span>
          {#if item.attachments.length > 0}<span class="chip">{item.attachments.length} adj.</span>{/if}
          {#if item.uncertain}<span class="chip" data-tone="danger">dudoso</span>{/if}
          {#if editable && queue.paused && !item.uncertain}
            <button class="btn" disabled={busy || !connection.online} onclick={() => { editing = item.id; text = item.text; }}>Editar</button>
            <button class="btn" aria-label="Subir mensaje {i + 1}" disabled={busy || uncertain || i === 0 || !connection.online} onclick={() => void change({ type: 'move_queued', data: { session, entry: item.id, before: queue.items[i - 1].id } })}>↑</button>
            <button class="btn" aria-label="Bajar mensaje {i + 1}" disabled={busy || uncertain || i === queue.items.length - 1 || !connection.online} onclick={() => void change({ type: 'move_queued', data: { session, entry: item.id, before: queue.items[i + 2]?.id ?? null } })}>↓</button>
          {/if}
          <button class="btn btn--icon queue__drop" type="button" disabled={busy || !connection.online} aria-label="Descartar el mensaje {i + 1} de la cola" title="Descartar" onclick={() => void change({ type: 'discard_queued', data: { session, entry: item.id } })}><X size={12} weight="bold" aria-hidden="true" /></button>
        </li>
        {#if editing === item.id}
          <li class="queue__editor">
            <textarea class="field" aria-label="Editar mensaje en cola" bind:value={text} disabled={busy}></textarea>
            <button class="btn" disabled={busy || !queue.paused || !connection.online || (!text.trim() && item.attachments.length === 0)} onclick={() => void change({ type: 'edit_queued', data: { session, entry: item.id, text } })}>Guardar mensaje</button>
            <button class="btn" disabled={busy} onclick={() => (editing = null)}>Cancelar edición</button>
          </li>
        {/if}
      {/each}
    </ol>
  </section>
{/if}

<style>
  @layer components {
    .queue { flex: none; margin: 0; padding: var(--space-2) var(--space-3); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); display: grid; gap: var(--space-2); }
    .queue__head { display: flex; align-items: center; gap: var(--space-2); }
    .queue__title { font-size: var(--fs-2); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .queue__grow { flex: 1; }
    .queue__list { display: grid; gap: 2px; max-height: 280px; overflow-y: auto; }
    .queue__editor { display: grid; gap: var(--space-2); }
    .queue__hint { color: var(--fg-muted); font-size: var(--fs-1); }
    .queue__item { display: flex; align-items: center; gap: var(--space-2); min-width: 0; font-size: var(--fs-2); }
    .queue__item[data-uncertain='true'] { color: var(--danger); }
    .queue__n { color: var(--fg-subtle); width: 1.5em; text-align: right; flex: none; }
    .queue__text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .queue__drop { width: 24px; height: 24px; border-color: transparent; background: transparent; box-shadow: none; }
  }
</style>
