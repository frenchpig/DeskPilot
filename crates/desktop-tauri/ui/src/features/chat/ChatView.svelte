<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { chat, interactions, palette, rt, sessions, settings } from '../../lib/stores/index.ts';
  import VirtualList from '../../lib/virtual/VirtualList.svelte';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import AgentBar from './AgentBar.svelte';
  import { installDrop } from './attach-input.ts';
  import ChatRow from './ChatRow.svelte';
  import Composer from './Composer.svelte';
  import ExportDialog from './ExportDialog.svelte';
  import { jumpToSequence } from './jump.ts';
  import PermissionCard from './PermissionCard.svelte';
  import PlanApprovalCard from './PlanApprovalCard.svelte';
  import QuestionForm from './QuestionForm.svelte';
  import QueueStrip from './QueueStrip.svelte';
  import SearchBar from './SearchBar.svelte';
  import { clearHighlight, entryText, highlightIn, search } from './search.svelte.ts';
  import ThinkingRow from './ThinkingRow.svelte';
  import { chatView } from './view.svelte.ts';

  const STREAM_KEY = 'streaming';
  const THINK_KEY = 'thinking';

  let root = $state<HTMLDivElement>();
  let dragOver = $state(false);

  const session = $derived(sessions.activeId);
  const summary = $derived(sessions.active);
  const slice = $derived(chat.slice(session));
  const loaded = $derived(session !== null && chat.has(session));
  const hasStream = $derived(slice.streaming.length > 0);
  const hasThink = $derived(slice.thinking.length > 0 && !hasStream);
  const busy = $derived(hasStream || summary?.status === 'busy');
  const entryCount = $derived(slice.entries.length);
  const count = $derived(entryCount + (hasThink ? 1 : 0) + (hasStream ? 1 : 0));
  const head = $derived(interactions.head(session));
  const meta = $derived(session ? sessions.meta[session] : undefined);
  const older = $derived(session !== null && chat.loadingOlder.has(session));

  /** Clave estable: la secuencia del servidor, no la posición. */
  function keyOf(index: number): string | number {
    if (index < entryCount) return slice.entries[index].sequence;
    return hasThink && index === entryCount ? THINK_KEY : STREAM_KEY;
  }

  /** Al cambiar de sesión se cierran la búsqueda y el modo de selección. */
  $effect(() => {
    void session;
    untrack(() => {
      search.close();
      clearHighlight();
      chatView.selecting = false;
      chatView.selected = new Set();
    });
  });

  /** Ir a la coincidencia vigente de la búsqueda y resaltar el texto. */
  $effect(() => {
    const sequence = search.current;
    const query = search.query;
    const id = session;
    untrack(() => {
      const scroller = root?.querySelector<HTMLElement>('.vlist');
      if (!search.open || sequence === null || !scroller || !id) {
        clearHighlight();
        return;
      }
      void jumpToSequence(id, sequence, scroller).then((ok) => {
        const row = ok ? root?.querySelector<HTMLElement>(`[data-seq="${sequence}"]`) : null;
        if (row) highlightIn(row, query);
      });
    });
  });

  /** Copia los mensajes marcados en el modo de selección. */
  async function copySelected(): Promise<void> {
    const picked = slice.entries.filter((e) => chatView.selected.has(e.sequence)).map((e) => entryText(e.item));
    if (picked.length === 0) {
      palette.say('Marca al menos un mensaje.');
      return;
    }
    try {
      await navigator.clipboard.writeText(picked.join('\n\n'));
      palette.say(`${picked.length} mensajes copiados.`);
      chatView.toggleSelecting();
    } catch {
      palette.say('No se pudo copiar al portapapeles.');
    }
  }

  onMount(() => (root ? installDrop(root, (over) => (dragOver = over)) : undefined));
</script>

<div class="chat" bind:this={root} data-layout={chatView.layout} data-over={dragOver}>
  {#if summary}
    <AgentBar {summary} model={meta?.model ?? ''} mode={meta?.permissionMode ?? 'default'} collaboration={meta?.collaborationMode ?? 'default'} {busy} />
  {/if}
  {#if search.open && session}<SearchBar {session} />{/if}
  {#if chatView.selecting}
    <div class="chat__select" role="status">
      <span>{chatView.selected.size} seleccionados</span>
      <button class="btn" type="button" onclick={() => void copySelected()}>Copiar selección</button>
      <button class="btn" type="button" onclick={() => chatView.toggleSelecting()}>Salir del modo selección</button>
    </div>
  {/if}
  {#if session === null}
    <div class="chat__empty">
      <p>No hay sesiones abiertas. Pulsa {settings.keymap.label('new_session')} o abre la paleta (Ctrl K) para crear una.</p>
      <button class="btn btn--primary" type="button" onclick={() => dialogs.open('projects')}>Elegir proyecto</button>
    </div>
  {:else if !loaded}
    <div class="chat__loading"><Skeleton lines={6} label="Cargando la conversación" /></div>
  {:else}
    {#if count === 0}<p class="chat__empty">Aún no hay mensajes. Escribe una orden abajo para empezar.</p>{/if}
    {#if older}<p class="chat__older" role="status">Cargando historia anterior…</p>{/if}
    <VirtualList {count} {keyOf} label="Conversación" estimate={110} onreachtop={() => session && void rt().sync.loadOlder(session)}>
      {#snippet row(i)}
        {#if i < entryCount}
          {@const entry = slice.entries[i]}
          <ChatRow
            item={entry.item}
            sequence={entry.sequence}
            matched={search.open && search.current === entry.sequence}
            selecting={chatView.selecting}
            selected={chatView.selected.has(entry.sequence)}
            ontoggle={(seq) => chatView.toggleSelected(seq)}
          />
        {:else if hasThink && i === entryCount}
          <ThinkingRow text={slice.thinking} />
        {:else}
          <ChatRow streaming={slice.streaming} />
        {/if}
      {/snippet}
    </VirtualList>
  {/if}
  {#if head && session !== null && summary}
    <div class="chat__dock">
      {#key head.id}
        {#if head.kind === 'permission'}
          <PermissionCard interaction={head} pending={interactions.list(session).length} />
        {:else if head.kind === 'plan'}
          <PlanApprovalCard interaction={head} {session} agent={summary.agent} pending={interactions.list(session).length} />
        {:else}
          <QuestionForm interaction={head} pending={interactions.list(session).length} />
        {/if}
      {/key}
    </div>
  {/if}
  {#if session !== null && summary}
    <QueueStrip {session} />
    <Composer {session} cwd={summary.cwd} {busy} acceptsWhileBusy={summary.capabilities.accepts_while_busy} oninterrupt={() => void rt().actions.interrupt()} />
  {/if}
  {#if dragOver}<div class="chat__drop" aria-hidden="true"><p>Suelta imágenes o PDF para adjuntarlos</p></div>{/if}
</div>
{#if chatView.exportOpen && session}<ExportDialog {session} />{/if}

<style>
  @layer components {
    .chat { position: relative; display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .chat__loading { flex: 1; padding: var(--space-5); }
    .chat__empty { padding: var(--space-5); color: var(--fg-muted); font-size: var(--fs-2); display: grid; gap: var(--space-3); justify-items: start; }
    .chat__older { flex: none; padding: var(--space-1) var(--space-5); font-size: var(--fs-1); color: var(--fg-muted); }
    .chat__dock { flex: 0 1 auto; max-height: 42vh; overflow-y: auto; padding-top: var(--space-3); border-top: 1px solid var(--line); }
    /* La conversación nunca desaparece por muy grandes que sean la tarjeta o el compositor. */
    .chat :global(.vlist) { min-height: 140px; }
    .chat__select { flex: none; display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--line); font-size: var(--fs-2); }
    .chat__drop { position: absolute; inset: var(--space-2); z-index: var(--z-popover); display: grid; place-items: center; background: color-mix(in srgb, var(--bg), transparent 15%); border: 2px dashed var(--accent); border-radius: var(--pane-radius); color: var(--accent-text); font-size: var(--fs-4); pointer-events: none; }
    .chat[data-layout='zen'] :global(.abar__cwd) { display: none; }
    .chat[data-layout='zen'] :global(.row) { padding-block: 2px; }
    .chat[data-layout='original'] :global(.msg--user) { background: transparent; border: 0; border-left: 2px solid var(--accent); border-radius: 0; }
  }
</style>
