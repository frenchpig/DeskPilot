<script lang="ts">
  import Plus from 'phosphor-svelte/lib/Plus';
  import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
  import X from 'phosphor-svelte/lib/X';
  import { flip } from '../../lib/motion/flip.ts';
  import { prefs, sessions, settings, unseen } from '../../lib/stores/index.ts';
  import { relayChip, relayContinuesTitle, relayLabel, relayRole } from '../chat/relay.ts';
  import AgentMark from './AgentMark.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import { liveLabel, tabSuffix } from './live-label.ts';
  import PendingBadge from './PendingBadge.svelte';
  import { sessionPending, shownPhase } from './phase.ts';
  import { navigate } from './registry.ts';
  import StatusMark from './StatusMark.svelte';

  let list = $state<HTMLUListElement>();
  /** La pestaña activa solo se resalta en el chat: en Misiones, Ajustes o Uso la sesión no es lo que se está mirando. */
  const inChat = $derived(settings.view === 'chat');

  /** La pestaña activa siempre queda a la vista cuando la tira desborda. */
  $effect(() => {
    const id = sessions.activeId;
    if (!list || id === null) return;
    list.querySelector<HTMLElement>(`[data-flip="${CSS.escape(id)}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });

  /** La pestaña nueva se abre en el proyecto vigente; sin sesiones, se elige uno. */
  function newTab(): void {
    const active = sessions.active;
    if (active) dialogs.open('launcher', { project: { path: active.cwd, name: active.project } });
    else dialogs.open('projects');
  }
</script>

<div class="tabs" data-role="tabs">
  <ul class="tabs__list" aria-label="Sesiones abiertas" bind:this={list} use:flip={sessions.openTabs.join()}>
    {#each sessions.tabs as s (s.id)}
      {@const pending = sessionPending(s.id, s.status)}
      {@const ready = pending === 0 && unseen.has(s.id)}
      {@const suffix = tabSuffix(s, shownPhase(s.id, s.status), ready)}
      {@const chip = relayChip(s.relay)}
      {@const continues = relayContinuesTitle(s.relay, sessions.list)}
      <li class="tab" data-role="tab" data-flip={s.id} data-active={sessions.activeId === s.id && inChat} data-dim={sessions.activeId === s.id && !inChat} data-pending={pending > 0} data-unseen={ready} data-relay={relayRole(s.relay)}>
        <button
          class="tab__main hv"
          data-role="tab-main"
          type="button"
          aria-current={sessions.activeId === s.id && inChat ? 'true' : undefined}
          title="{s.label} · {s.project}{continues ? ` · ${continues}` : ''}{ready ? ' · Listo' : ''}. Doble clic para renombrar"
          onclick={() => { sessions.open(s.id); void navigate('chat'); }}
          ondblclick={() => dialogs.open('rename', { session: s.id })}
        >
          <StatusMark status={shownPhase(s.id, s.status)} agents={s.active_agents} end={s} compact />
          <span class="agent-badge agent-badge--tab" title={s.agent}><AgentMark agent={s.agent} size={11} /></span>
          <span class="tab__label" title={liveLabel(s.label, shownPhase(s.id, s.status), ready, s.silent_since != null)}>{relayLabel(s.label, s.relay)}</span>
          {#if suffix}<span class="tab__state" data-phase={shownPhase(s.id, s.status)}>· {suffix}</span>{/if}
          {#if chip}<span class="chip" data-tone={chip.tone} data-role="relay-chip">{chip.text}</span>{/if}
          {#if ready}<span class="chip" data-tone="ok" aria-label="Listo para ver">Listo</span>{/if}
          <PendingBadge count={pending} />
        </button>
        <button class="tab__close hv" type="button" aria-label="Cerrar sesión {s.label}" title="Cerrar sesión" onclick={() => dialogs.open('close', { session: s.id })}>
          <X size={12} weight="bold" aria-hidden="true" />
        </button>
      </li>
    {/each}
  </ul>
  <button class="btn btn--icon" type="button" aria-label="Nueva sesión" title="Nueva sesión" onclick={newTab}>
    <Plus size={16} aria-hidden="true" />
  </button>
  <button class="btn btn--icon tabs__side" type="button" data-drawer-toggle="side" aria-label="Mostrar u ocultar el panel lateral" aria-pressed={prefs.interfaceMode === 'world' ? prefs.worldPanelOpen : settings.sideShown} onclick={() => prefs.interfaceMode === 'world' ? prefs.worldPanelOpen = !prefs.worldPanelOpen : settings.toggleSide()}>
    <SidebarSimple size={16} aria-hidden="true" />
  </button>
</div>

<style>
  @layer components {
    .tabs { flex: none; display: flex; align-items: center; gap: var(--space-2); min-height: var(--tabs-h); padding: 0 var(--space-2); border-bottom: 1px solid var(--line); }
    .tabs__list { flex: 1; min-width: 0; display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; }
    /*
     * Las pestañas se comprimen (con elipsis) hasta un mínimo legible y solo entonces la tira desborda. La activa y las que
     * llevan contador no se comprimen por debajo de unos 12 caracteres de etiqueta (marca + etiqueta + contador + cierre).
     */
    .tab { position: relative; display: inline-flex; align-items: center; flex: 0 1 220px; min-width: 112px; border-radius: var(--btn-radius); color: var(--fg-muted); }
    .tab[data-active='true'], .tab[data-pending='true'], .tab[data-unseen='true'] { min-width: 184px; }
    .tab[data-unseen='true'] { color: var(--ok); }
    .tab[data-active='true'] { flex-shrink: 0; }
    .tab[data-active='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); font-weight: 600; }
    .tab__main { display: inline-flex; flex: 1; align-items: center; gap: var(--space-2); min-width: 0; height: 32px; padding: 0 4px 0 var(--space-3); border-radius: inherit; font-size: var(--fs-2); }
    /* Subrayado de la pestaña de la sesión cuando se mira otra vista; una línea, no una sombra (la TUI no tiene sombras). */
    .tab[data-dim='true']::after { content: ''; position: absolute; inset: auto 0 0 0; height: 2px; background: var(--line-strong, var(--line)); pointer-events: none; }
    .tab__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* La que continúa a otra se subraya con punteado de acento; la relevada se atenúa. Solo líneas y opacidad, sin sombras. */
    .tab[data-relay='to'] .tab__label { text-decoration: underline dotted var(--accent); text-underline-offset: 3px; }
    .tab[data-relay='from'] .tab__label { opacity: 0.7; }
    .tab__state { flex: none; max-width: 16ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: 0.7; font-size: 0.9em; }
    .tab__close { display: inline-grid; place-items: center; width: 24px; height: 24px; margin-right: 4px; border-radius: var(--chip-radius); color: inherit; opacity: 0.75; }
    .tab__close:hover { opacity: 1; }
  }
</style>
