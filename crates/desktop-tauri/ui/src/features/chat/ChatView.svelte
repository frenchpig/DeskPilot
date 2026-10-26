<script lang="ts">
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { chat, interactions, rt, sessions } from '../../lib/stores/index.ts';
  import VirtualList from '../../lib/virtual/VirtualList.svelte';
  import AgentBar from './AgentBar.svelte';
  import ChatRow from './ChatRow.svelte';
  import Composer from './Composer.svelte';
  import PermissionCard, { type Decision } from './PermissionCard.svelte';
  import QuestionForm from './QuestionForm.svelte';

  const STREAM_KEY = 'streaming';
  const session = $derived(sessions.activeId);
  const slice = $derived(chat.slice(session));
  const loaded = $derived(session !== null && chat.has(session));
  const hasStream = $derived(slice.streaming.length > 0);
  const count = $derived(slice.entries.length + (hasStream ? 1 : 0));
  const head = $derived(interactions.head(session));
  const meta = $derived(session ? sessions.meta[session] : undefined);

  /** Clave estable: la secuencia del servidor, no la posición. */
  function keyOf(index: number): string | number {
    return index < slice.entries.length ? slice.entries[index].sequence : STREAM_KEY;
  }

  function resolve(decision: Decision): void {
    void rt().actions.resolvePermission(decision);
  }
</script>

<div class="chat">
  {#if sessions.active}
    <AgentBar summary={sessions.active} model={meta?.model ?? ''} mode={meta?.permissionMode ?? 'default'} busy={hasStream} />
  {/if}
  {#if session === null}
    <p class="chat__empty">No hay sesiones abiertas. Pulsa F2 o abre la paleta (Ctrl K) para crear una.</p>
  {:else if !loaded}
    <div class="chat__loading"><Skeleton lines={6} label="Cargando la conversación" /></div>
  {:else}
    {#if count === 0}<p class="chat__empty">Aún no hay mensajes. Escribe una orden abajo para empezar.</p>{/if}
    <VirtualList {count} {keyOf} label="Conversación" estimate={110} onreachtop={() => session && void rt().sync.loadOlder(session)}>
      {#snippet row(i)}
        {#if i < slice.entries.length}
          <ChatRow item={slice.entries[i].item} />
        {:else}
          <ChatRow streaming={slice.streaming} />
        {/if}
      {/snippet}
    </VirtualList>
  {/if}
  {#if head && session !== null}
    <div class="chat__dock">
      {#key head.id}
        {#if head.kind === 'permission'}
          <PermissionCard interaction={head} pending={interactions.list(session).length} onresolve={(_, d) => resolve(d)} />
        {:else}
          <QuestionForm interaction={head} pending={interactions.list(session).length} onresolve={(_, answers) => void rt().actions.resolveAnswers(answers)} />
        {/if}
      {/key}
    </div>
  {/if}
  <Composer busy={hasStream} onsend={(t) => void rt().actions.send(t)} oninterrupt={() => void rt().actions.interrupt()} />
</div>

<style>
  @layer components {
    .chat { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .chat__loading { flex: 1; padding: var(--space-5); }
    .chat__empty { padding: var(--space-5); color: var(--fg-muted); font-size: var(--fs-2); }
    .chat__dock { flex: none; padding-top: var(--space-3); border-top: 1px solid var(--line); }
  }
</style>
