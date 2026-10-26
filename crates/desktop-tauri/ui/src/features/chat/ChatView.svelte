<script lang="ts">
  import { app } from '../../lib/app.svelte.ts';
  import VirtualList from '../../lib/virtual/VirtualList.svelte';
  import AgentBar from './AgentBar.svelte';
  import ChatRow from './ChatRow.svelte';
  import Composer from './Composer.svelte';
  import PermissionCard, { type Decision } from './PermissionCard.svelte';
  import QuestionForm from './QuestionForm.svelte';

  const STREAM_KEY = 'streaming';
  const hasStream = $derived(app.streaming.length > 0);
  const count = $derived(app.entries.length + (hasStream ? 1 : 0));
  const head = $derived(app.interactions[0]);

  const DECISION_NOTE: Record<Decision, string> = {
    allow: 'Permiso concedido.',
    always: 'Permiso concedido y recordado para esta sesión.',
    deny: 'Permiso denegado.',
  };

  /** Clave estable: la secuencia del servidor, no la posición. */
  function keyOf(index: number): string | number {
    return index < app.entries.length ? app.entries[index].sequence : STREAM_KEY;
  }
</script>

<div class="chat">
  <AgentBar summary={app.snapshot.summary} model={app.snapshot.model} mode={app.snapshot.permission_mode} busy={hasStream} />
  <VirtualList {count} {keyOf} label="Conversación" estimate={110}>
    {#snippet row(i)}
      {#if i < app.entries.length}
        <ChatRow item={app.entries[i].item} />
      {:else}
        <ChatRow streaming={app.streaming} />
      {/if}
    {/snippet}
  </VirtualList>
  {#if count === 0}<p class="chat__empty">Aún no hay mensajes. Escribe una orden abajo para empezar.</p>{/if}
  {#if head}
    <div class="chat__dock">
      {#key head.id}
        {#if head.kind === 'permission'}
          <PermissionCard interaction={head} pending={app.interactions.length} onresolve={(id, d) => app.resolve(id, DECISION_NOTE[d])} />
        {:else}
          <QuestionForm interaction={head} pending={app.interactions.length} onresolve={(id) => app.resolve(id, 'Respuestas enviadas al agente.')} />
        {/if}
      {/key}
    </div>
  {/if}
  <Composer busy={hasStream} onsend={(t) => app.send(t)} oninterrupt={() => app.interrupt()} />
</div>

<style>
  @layer components {
    .chat { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .chat__empty { padding: var(--space-5); color: var(--fg-muted); font-size: var(--fs-2); }
    .chat__dock { flex: none; padding-top: var(--space-3); border-top: 1px solid var(--line); }
  }
</style>
