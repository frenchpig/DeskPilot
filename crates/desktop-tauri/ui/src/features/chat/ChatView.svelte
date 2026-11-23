<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import Skeleton from '../../lib/ui/Skeleton.svelte';
  import { chat, interactions, palette, rt, sessions } from '../../lib/stores/index.ts';
  import VirtualList from '../../lib/virtual/VirtualList.svelte';
  import FirstRun from '../shell/FirstRun.svelte';
  import { activityText } from './activity.ts';
  import ActivityPill from './ActivityPill.svelte';
  import AgentBar from './AgentBar.svelte';
  import { installDrop } from './attach-input.ts';
  import ChatRow from './ChatRow.svelte';
  import Composer from './Composer.svelte';
  import ExportDialog from './ExportDialog.svelte';
  import RelayNotice from './RelayNotice.svelte';
  import { jumpToSequence } from './jump.ts';
  import { liveActivity } from './live-activity.ts';
  import OrchestratorDock from './OrchestratorDock.svelte';
  import { turnAssistant } from './orchestrator.ts';
  import SwarmLive from './SwarmLive.svelte';
  import PermissionCard from './PermissionCard.svelte';
  import PlanApprovalCard from './PlanApprovalCard.svelte';
  import QuestionSheet from './QuestionSheet.svelte';
  import { agentKey } from '../panels/model.ts';
  import { swarmDismissed } from './swarm-focus.svelte.ts';
  import { pinnedFailures } from './swarm-summary.ts';
  import { feed } from '../panels/feed.svelte.ts';
  import QueueStrip from './QueueStrip.svelte';
  import SearchBar from './SearchBar.svelte';
  import { clearHighlight, entryText, highlightIn, search } from './search.svelte.ts';
  import StepGroup from './StepGroup.svelte';
  import { buildRows, rowOfSequence } from './steps.ts';
  import ThinkingRow from './ThinkingRow.svelte';
  import { chatView } from './view.svelte.ts';
  import TerminalDock from './TerminalDock.svelte';
  import { terminal } from './terminal.svelte.ts';
  import WorkingRow from './WorkingRow.svelte';

  const STREAM_KEY = 'streaming';
  const THINK_KEY = 'thinking';
  const WORK_KEY = 'working';

  let root = $state<HTMLDivElement>();
  let dock = $state<HTMLDivElement>();
  let dragOver = $state(false);

  const session = $derived(sessions.activeId);
  const summary = $derived(sessions.active);
  const slice = $derived(chat.slice(session));
  const loaded = $derived(session !== null && chat.has(session));
  const syncError = $derived(chat.syncError(session));
  /** Esperando la respuesta del núcleo tras abrir el chat: con copia en caché se pinta y se avisa; sin ella, skeleton. */
  const refreshing = $derived(chat.isAwaiting(session));
  const slow = $derived(chat.isSlow(session));
  /** El servicio rechaza la sesión de forma persistente: se muestra el motivo y un botón para reintentar. */
  const loadError = $derived(chat.errorOf(session));
  const hasStream = $derived(slice.streaming.length > 0);
  const hasThink = $derived(slice.thinking.length > 0 && !hasStream);
  const busy = $derived(hasStream || summary?.status === 'busy');
  /** Filas de la lista: las herramientas consecutivas van juntas en un grupo de pasos. */
  const rows = $derived(buildRows(slice.entries));
  const rowCount = $derived(rows.length);
  const head = $derived(interactions.head(session));
  const meta = $derived(session ? sessions.meta[session] : undefined);
  const older = $derived(session !== null && chat.loadingOlder.has(session));
  /** Lo que hace el agente ahora (herramienta en curso, escritura, espera de la persona), derivado del chat. */
  const activity = $derived(liveActivity(session));
  const orchText = $derived(turnAssistant(slice.entries, slice.streaming));
  const swarmAgents = $derived(feed.entry(session)?.data.agents ?? []);
  const swarmWorking = $derived(swarmAgents.filter((a) => a.done === null));
  /** Los fallidos no desaparecen al terminar: quedan fijados en el swarm hasta que la persona los quita. */
  const swarmFailed = $derived(pinnedFailures(swarmAgents, swarmDismissed, agentKey));
  /** Mientras el turno está en curso y no llega texto ni razonamiento, el último «mensaje» es la mascota trabajando (como la TUI). */
  const working = $derived(activity !== null && !hasStream && !hasThink);
  const count = $derived(rowCount + (hasThink ? 1 : 0) + (hasStream ? 1 : 0) + (working ? 1 : 0));
  /** Texto del botón «ir al final»: si hay actividad, la nombra. */
  const tailLabel = $derived(activity ? `Actividad nueva · ${activityText(activity)}` : 'Ir al final');
  const INTERRUPT_GRACE_MS = 10_000;

  /**
   * Al aparecer una tarjeta el foco pasa al dock para que Y/N/A/S/D y Esc actúen sobre ella, salvo que la persona esté
   * escribiendo en un campo (entonces no se le quita el foco; sigue pudiendo usar Alt+Y / Alt+D o el ratón).
   */
  $effect(() => {
    const id = head?.id;
    if (!id) return;
    void tick().then(() => {
      const active = document.activeElement as HTMLElement | null;
      const typing = !!active && active !== document.body && active.closest('input, textarea, select, [contenteditable]') !== null;
      if (!typing) dock?.focus({ preventScroll: true });
    });
  });

  /** «Interrumpiendo…» termina cuando el agente deja de estar ocupado (o a los 10 s, por si la orden no tuvo efecto). */
  $effect(() => {
    const id = session;
    if (!id || !chatView.interrupting.has(id)) return;
    if (!busy) {
      chatView.setInterrupting(id, false);
      return;
    }
    const timer = setTimeout(() => chatView.setInterrupting(id, false), INTERRUPT_GRACE_MS);
    return () => clearTimeout(timer);
  });

  /** Clave estable: la secuencia del servidor (o la del primer paso del grupo), no la posición. */
  function keyOf(index: number): string | number {
    if (index < rowCount) {
      const row = rows[index];
      return row.kind === 'entry' ? slice.entries[row.index].sequence : row.key;
    }
    if (hasThink) return THINK_KEY;
    return hasStream ? STREAM_KEY : WORK_KEY;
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
      const rowMap = { indexOf: (s: number) => rowOfSequence(rows, slice.entries, s), count: () => count };
      void jumpToSequence(id, sequence, scroller, rowMap).then((ok) => {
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
    <FirstRun />
  {:else if !loaded && loadError !== null}
    <div class="chat__loading chat__error" role="alert">
      <p class="chat__error-title">No se pudo cargar este chat</p>
      <p class="chat__error-detail">{loadError}</p>
      <button class="btn" type="button" onclick={() => void rt().sync.retry(session)}>Reintentar</button>
    </div>
  {:else if !loaded}
    {#if syncError}
      <div class="chat__loading chat__failure" role="alert">
        <p>No se pudo cargar la conversación. {syncError}</p>
        <button class="btn" type="button" onclick={() => void rt().sync.fetch(session)}>Reintentar</button>
      </div>
    {:else}
      <div class="chat__loading">
        <Skeleton lines={6} label={slow ? 'Tardando más de lo normal en cargar la conversación' : 'Cargando la conversación'} />
        {#if slow}<p class="chat__slow">Tardando más de lo normal…</p>{/if}
      </div>
    {/if}
  {:else}
    {#if loadError !== null}
      <p class="chat__sync chat__sync--error" role="alert">
        No se pudo actualizar este chat: {loadError}
        <button class="btn" type="button" onclick={() => void rt().sync.retry(session)}>Reintentar</button>
      </p>
    {/if}
    {#if refreshing}
      <p class="chat__sync" role="status"><span class="chat__sync-bar" aria-hidden="true"></span>{slow ? 'Tardando más de lo normal…' : 'Actualizando…'}</p>
    {/if}
    {#if count === 0 && !refreshing}<p class="chat__empty">Aún no hay mensajes. Escribe una orden abajo para empezar.</p>{/if}
    {#if older}<p class="chat__older" role="status">Cargando historia anterior…</p>{/if}
    {#key session}
      <VirtualList {count} {keyOf} label="Conversación" estimate={110} {tailLabel} onreachtop={() => session && void rt().sync.loadOlder(session)}>
        {#snippet row(i)}
          {#if i < rowCount}
            {@const model = rows[i]}
            {#if model.kind === 'entry'}
              {@const entry = slice.entries[model.index]}
              <ChatRow
                item={entry.item}
                sequence={entry.sequence}
                matched={search.open && search.current === entry.sequence}
                selecting={chatView.selecting}
                selected={chatView.selected.has(entry.sequence)}
                ontoggle={(seq) => chatView.toggleSelected(seq)}
              />
            {:else}
              <StepGroup
                groupKey={model.key}
                steps={model.indices.map((k) => slice.entries[k])}
                matched={search.open ? search.current : null}
                selecting={chatView.selecting}
                selected={chatView.selected}
                ontoggle={(seq) => chatView.toggleSelected(seq)}
              />
            {/if}
          {:else if hasThink}
            <ThinkingRow text={slice.thinking} />
          {:else if hasStream}
            <ChatRow streaming={slice.streaming} />
          {:else if activity}
            <WorkingRow {activity} />
          {/if}
        {/snippet}
      </VirtualList>
    {/key}
  {/if}
  {#if head && session !== null && summary}
    <div class="chat__dock" data-card-scope data-kind={head.kind} bind:this={dock} tabindex="-1" role="group" aria-label="Acción pendiente del agente">
      {#key head.id}
        {#if head.kind === 'permission'}
          <PermissionCard interaction={head} pending={interactions.list(session).length} />
        {:else if head.kind === 'plan'}
          <PlanApprovalCard interaction={head} {session} agent={summary.agent} pending={interactions.list(session).length} />
        {:else}
          <QuestionSheet interaction={head} pending={interactions.list(session).length} />
        {/if}
      {/key}
    </div>
  {/if}
  {#if session !== null && summary}
    {#if swarmWorking.length > 0 || swarmFailed.length > 0}
      <div class="chat__orch">
        <SwarmLive agents={swarmWorking} failed={swarmFailed} text={orchText} {busy} pose={activity?.pose ?? 'spawn'} locked={!!head} />
      </div>
    {:else if busy}
      <div class="chat__orch">
        <OrchestratorDock text={orchText} {busy} pose={activity?.pose ?? 'think'} compact={!!head} />
      </div>
    {/if}
    <ActivityPill {activity} />
    <RelayNotice relay={summary.relay} />
    <QueueStrip {session} />
    {#if terminal.open}<TerminalDock {session} cwd={summary.cwd} />{/if}
    <Composer {session} cwd={summary.cwd} {busy} acceptsWhileBusy={summary.capabilities.accepts_while_busy} />
  {/if}
  {#if dragOver}<div class="chat__drop" aria-hidden="true"><p>Suelta imágenes o PDF para adjuntarlos</p></div>{/if}
</div>
{#if chatView.exportOpen && session}<ExportDialog {session} />{/if}

<style>
  @layer components {
    .chat { container: chat / inline-size; position: relative; display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .chat__loading { flex: 1; padding: var(--space-5); }
    .chat__failure { display: grid; align-content: start; justify-items: start; gap: var(--space-3); color: var(--fg-muted); }
    .chat__failure p { margin: 0; }
    .chat__empty { padding: var(--space-5); color: var(--fg-muted); font-size: var(--fs-2); display: grid; gap: var(--space-3); justify-items: start; }
    .chat__error { display: grid; gap: var(--space-3); align-content: start; justify-items: start; }
    .chat__error-title { margin: 0; font-size: var(--fs-2); color: var(--fg); }
    .chat__error-detail { margin: 0; font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; }
    .chat__sync--error { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; overflow: visible; }
    .chat__slow { margin: var(--space-3) 0 0; font-size: var(--fs-1); color: var(--fg-muted); }
    .chat__sync { position: relative; flex: none; margin: 0; padding: var(--space-1) var(--space-5); overflow: hidden; font-size: var(--fs-1); color: var(--fg-muted); }
    .chat__sync-bar { position: absolute; top: 0; left: 0; width: 100%; height: 2px; background: var(--accent); opacity: 0.6; transform: translateX(-100%); animation: chat-sync-sweep 1.4s ease-in-out infinite; }
    @keyframes chat-sync-sweep { to { transform: translateX(100%); } }
    @media (prefers-reduced-motion: reduce) {
      .chat__sync-bar { animation: none; transform: none; }
    }
    .chat__older { flex: none; padding: var(--space-1) var(--space-5); font-size: var(--fs-1); color: var(--fg-muted); }
    /* El dock es la única región con scroll de la tarjeta pendiente: nunca se encoge (la conversación cede antes) y, si la tarjeta lo supera, hace scroll interno con las acciones fijas. */
    .chat__dock { flex: 0 1 auto; min-height: min(var(--chat-dock-min, 160px), 33%); max-height: 30%; overflow-y: auto; padding-top: var(--space-3); border-top: 1px solid var(--line); outline: none; }
    /* Una pregunta es una hoja sobre la conversación: toma todo el alto libre (la charla se oculta hasta responder o minimizar) para que quepa sin scroll; minimizada, vuelve a ser una línea. */
    .chat__dock[data-kind='question'] { flex: 1 1 auto; display: flex; flex-direction: column; max-height: none; overflow: hidden; padding-top: var(--space-2); border-top: 0; }
    .chat__dock[data-kind='question'] > :global(.qsheet) { flex: 1 1 auto; min-height: 0; }
    .chat:has(.chat__dock[data-kind='question']):not(:has(:global(.qsheet--min))) :global(.vwrap) { flex: 0 0 0; min-height: 0; overflow: hidden; }
    .chat__dock[data-kind='question']:has(:global(.qsheet--min)) { flex: none; min-height: 0; }
    /* Swarm desplegado = tablero: toma el alto de la conversación (que vuelve al plegarlo). */
    .chat__orch:has(:global(.slive[data-open='true'])) { flex: 1 1 auto; display: flex; flex-direction: column; max-height: none; overflow: hidden; }
    .chat:has(:global(.slive[data-open='true'])) :global(.vwrap) { flex: 0 0 0; min-height: 0; overflow: hidden; }
    /* Con la hoja abierta el swarm va plegado (una línea): no cede alto, la hoja sí. */
    .chat:has(.chat__dock[data-kind='question']) .chat__orch { flex: none; max-height: none; }
    /* Orquestador y swarm ceden alto antes que el compositor (flex: none) y hacen scroll interno; el tope es relativo al alto del chat, no de la ventana. */
    .chat__orch { flex: 0 1 auto; min-height: 0; max-height: 30%; overflow-y: auto; overscroll-behavior: contain; }
    /* La cabecera de la tarjeta se queda arriba (con el fondo de la propia tarjeta) para que el texto que se desplaza no la recorte. */
    .chat__dock :global(.card__head) { position: sticky; top: 0; z-index: 2; background: inherit; }
    /* Las acciones de la tarjeta (Permitir, Denegar, Enviar...) quedan siempre a la vista aunque la tarjeta sea más alta que el dock, con aire bajo ellas. */
    .chat__dock :global(:is(.card__actions, .qform__actions, .plan__actions)) { position: sticky; bottom: 0; z-index: 1; margin-top: 0; padding-block: var(--space-3) var(--space-2); background: linear-gradient(var(--surface-2), var(--surface-2)), var(--bg); border-top: 1px solid var(--line); }
    /* La conversación nunca desaparece por muy grandes que sean la tarjeta o el compositor. */
    .chat :global(.vwrap) { min-height: 140px; }
    .chat:has(.chat__dock) :global(.vwrap) { min-height: 0; }
    /* Con una acción pendiente, la píldora de actividad (redundante: la tarjeta ya pide la acción) se oculta para dejar sitio al comando; el swarm sigue a la vista, forzado a plegado por SwarmLive. */
    .chat:has(.chat__dock) :global(.act) { display: none; }
    .chat__select { flex: none; display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--line); font-size: var(--fs-2); }
    .chat__drop { position: absolute; inset: var(--space-2); z-index: var(--z-popover); display: grid; place-items: center; background: color-mix(in srgb, var(--bg), transparent 15%); border: 2px dashed var(--accent); border-radius: var(--pane-radius); color: var(--accent-text); font-size: var(--fs-4); pointer-events: none; }
    .chat[data-layout='zen'] :global(.abar__cwd) { display: none; }
    .chat[data-layout='zen'] :global(.row) { padding-block: 2px; }
    .chat[data-layout='original'] :global(.msg--user) { background: transparent; border: 0; border-left: 2px solid var(--accent); border-radius: 0; }
  }
</style>
