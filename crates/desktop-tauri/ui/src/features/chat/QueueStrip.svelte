<script lang="ts">
  import Pause from 'phosphor-svelte/lib/Pause';
  import Play from 'phosphor-svelte/lib/Play';
  import X from 'phosphor-svelte/lib/X';
  import { discardQueued, pauseQueue, resumeQueue } from './actions.ts';
  import { extras } from './extras.svelte.ts';

  let { session }: { session: string } = $props();

  const queue = $derived(extras.of(session).queue);
  const uncertain = $derived(queue.items.some((i) => i.uncertain));
</script>

{#if queue.items.length > 0 || queue.paused}
  <section class="queue" aria-label="Cola de mensajes">
    <header class="queue__head">
      <h3 class="queue__title">En cola <span class="num">({queue.items.length})</span></h3>
      {#if queue.paused}<span class="chip" data-tone="warn">En pausa</span>{/if}
      {#if uncertain}<span class="chip" data-tone="danger">Revisa la entrega dudosa</span>{/if}
      <span class="queue__grow"></span>
      {#if queue.paused}
        <button class="btn" type="button" title={uncertain ? 'Descarta o revisa el mensaje dudoso antes de reanudar' : 'Reanudar la entrega'} onclick={() => void resumeQueue()}><Play size={14} weight="fill" aria-hidden="true" />Reanudar</button>
      {:else}
        <button class="btn" type="button" onclick={() => void pauseQueue()}><Pause size={14} weight="fill" aria-hidden="true" />Pausar</button>
      {/if}
    </header>
    <ol class="queue__list">
      {#each queue.items as item, i (item.id)}
        <li class="queue__item" data-uncertain={item.uncertain}>
          <span class="queue__n num" aria-hidden="true">{i + 1}</span>
          <span class="queue__text" title={item.text}>{item.text || '(solo adjuntos)'}</span>
          {#if item.attachments.length > 0}<span class="chip">{item.attachments.length} adj.</span>{/if}
          {#if item.uncertain}<span class="chip" data-tone="danger">dudoso</span>{/if}
          <button class="btn btn--icon queue__drop" type="button" aria-label="Descartar el mensaje {i + 1} de la cola" title="Descartar" onclick={() => void discardQueued(item.id)}><X size={12} weight="bold" aria-hidden="true" /></button>
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  @layer components {
    .queue { flex: none; margin: 0 var(--space-4) var(--space-2); padding: var(--space-2) var(--space-3); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--pane-radius); display: grid; gap: var(--space-2); }
    .queue__head { display: flex; align-items: center; gap: var(--space-2); }
    .queue__title { font-size: var(--fs-2); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .queue__grow { flex: 1; }
    .queue__list { display: grid; gap: 2px; max-height: 120px; overflow-y: auto; }
    .queue__item { display: flex; align-items: center; gap: var(--space-2); min-width: 0; font-size: var(--fs-2); }
    .queue__item[data-uncertain='true'] { color: var(--danger); }
    .queue__n { color: var(--fg-subtle); width: 1.5em; text-align: right; flex: none; }
    .queue__text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .queue__drop { width: 24px; height: 24px; border-color: transparent; background: transparent; box-shadow: none; }
  }
</style>
