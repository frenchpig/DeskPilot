<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import FolderOpen from 'phosphor-svelte/lib/FolderOpen';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Plus from 'phosphor-svelte/lib/Plus';
  import X from 'phosphor-svelte/lib/X';
  import { connection, prefs, sessions, settings, unseen } from '../../lib/stores/index.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import ThemedTitle from '../../lib/theme/ThemedTitle.svelte';
  import type { SessionSummary } from '../../lib/types.ts';
  import { relayChip, relayContinuesTitle, relayLabel, relayRole } from '../chat/relay.ts';
  import { liveActivity } from '../chat/live-activity.ts';
  import AgentMark from './AgentMark.svelte';
  import { agentLabel } from './agents.ts';
  import { dialogs } from './dialogs.svelte.ts';
  import { footMascotSize } from './foot-mascot.ts';
  import { phaseTag, sessionDetail } from './live-label.ts';
  import Mascot from './Mascot.svelte';
  import { mascotChoice } from './mascot-choice.svelte.ts';
  import { mascotKind, narratesTool } from './mascot-choice.ts';
  import { mascotState } from './mascot.ts';
  import { onMount } from 'svelte';
  import PendingBadge from './PendingBadge.svelte';
  import { sessionPending, sessionPhase, shownPhase } from './phase.ts';
  import { endTone } from './session-end.ts';
  import { navigate } from './registry.ts';
  import StatusMark from './StatusMark.svelte';
  import { loadTreeSources, missionsFor, type TreeSource } from './tree-extras.ts';

  /** Los iconos de estado se cargan al pintar la primera misión: no pesan en el JS inicial. */
  const stateIcon = import('../../lib/ui/StateIcon.svelte').then((m) => m.default);

  /** Fuentes de misiones por proyecto: llegan al descargarse su módulo, un instante después de montar el árbol. */
  let sources = $state.raw<TreeSource[]>([]);
  onMount(() => {
    void loadTreeSources().then((found) => {
      sources = found;
      return Promise.all(found.map((s) => s.load()));
    });
  });

  let collapsed = $state<Record<string, boolean>>({});
  const voice = $derived(activeVoice());
  /** Sesiones que piden permiso o respuesta: arriba de todo, fuera de su proyecto, para no buscarlas. */
  const waiting = $derived(sessions.projects.flatMap((p) => p.sessions).filter((s) => sessionPending(s.id, s.status) > 0));
  const waitingIds = $derived(new Set(waiting.map((s) => s.id)));

  let viewportHeight = $state(typeof innerHeight === 'number' ? innerHeight : Infinity);
  /** Estado de la mascota: el de la sesión activa corregido por lo pendiente («esperando», no «trabajando»). */
  const mood = $derived(mascotState(
    sessions.active ? sessionPhase(sessions.active.id, sessions.active.status) : undefined, connection.online, endTone(sessions.active?.end_reason),
  ));
  /** Pose de la herramienta en curso; solo la usan las figuras que la narran (la pinza), para que no hable dos veces. */
  const pose = $derived(
    narratesTool(mascotKind(prefs.skin, themeById(prefs.skin).mascot, mascotChoice.picks)) ? (liveActivity(sessions.active?.id ?? null)?.pose ?? null) : null,
  );

  /** Abre la sesión en el chat; en ventana estrecha cierra el cajón también si ya era la sesión visible. */
  function open(id: string): void {
    sessions.open(id);
    void navigate('chat');
    settings.closeDrawer();
  }

  /** La sesión nueva se abre en el proyecto vigente; sin sesiones, se elige uno. */
  function newSession(): void {
    const active = sessions.active;
    if (active) dialogs.open('launcher', { project: { path: active.cwd, name: active.project } });
    else dialogs.open('projects');
  }

</script>

{#snippet sessionRow(s: SessionSummary)}
  {@const line = sessionDetail(s)}
  {@const pending = sessionPending(s.id, s.status)}
  {@const phase = shownPhase(s.id, s.status)}
  {@const ready = pending === 0 && unseen.has(s.id)}
  {@const chip = relayChip(s.relay)}
  {@const continues = relayContinuesTitle(s.relay, sessions.list)}
  {@const head = continues ? `${s.label} · ${s.project} · ${continues}` : `${s.label} · ${s.project}`}
  <li class="sess-item" data-role="row" data-unseen={ready} data-pending={pending > 0} data-relay={relayRole(s.relay)}>
    <button
      class="sess hv"
      data-role="row-main"
      type="button"
      aria-current={sessions.activeId === s.id && settings.view === 'chat' ? 'true' : undefined}
      title={line ? `${head}\n${line}` : head}
      onclick={() => open(s.id)}
    >
      <span class="agent-badge" title={agentLabel(s.agent)}><AgentMark agent={s.agent} /></span>
      <span class="sess__text">
        <span class="sess__label" data-role="t">{relayLabel(s.label, s.relay)}{#if phaseTag(phase, ready, s.silent_since != null).word} · {phaseTag(phase, ready, s.silent_since != null).word}{/if}</span>
        {#if line}<span class="sess__act" data-role="m" data-status={phase}>{line}</span>{/if}
      </span>
      {#if chip}<span class="chip" data-tone={chip.tone} data-role="relay-chip">{chip.text}</span>{/if}
      {#if ready}<span class="chip" data-tone="ok" aria-label="Listo para ver">Listo</span>{/if}
      <PendingBadge count={pending} />
      <StatusMark status={phase} agents={s.active_agents} end={s} compact />
    </button>
    <span class="sess__acts" data-role="row-actions">
      <button class="btn btn--icon sess__edit" type="button" aria-label="Renombrar {s.label}" title="Renombrar" onclick={() => dialogs.open('rename', { session: s.id })}>
        <PencilSimple size={12} aria-hidden="true" />
      </button>
      <button class="btn btn--icon sess__close" type="button" aria-label="Cerrar sesión {s.label}" title="Cerrar sesión" onclick={() => dialogs.open('close', { session: s.id })}>
        <X size={12} aria-hidden="true" />
      </button>
    </span>
  </li>
{/snippet}

<svelte:window bind:innerHeight={viewportHeight} />

<nav class="tree pane" id="shell-tree" data-region="tree" aria-label="Sesiones" tabindex="-1">
  <div class="tree__brand" data-role="tree-head">
    <span class="tree__brand-name"><ThemedTitle text={voice.brand} /></span>
    <span class="tree__acts">
      <button class="btn btn--icon tree__act" type="button" aria-label="Nueva sesión" title="Nueva sesión ({settings.keymap.label('new_session')})" onclick={newSession}>
        <Plus size={14} aria-hidden="true" />
      </button>
      <button class="btn btn--icon tree__act" type="button" aria-label="Proyectos" title="Proyectos: abrir, añadir o clonar" onclick={() => dialogs.open('projects')}>
        <FolderOpen size={14} aria-hidden="true" />
      </button>
    </span>
  </div>

  <div class="tree__scroll" data-slot="tree-body">
    {#if sessions.projects.length === 0}<p class="tree__empty" data-role="empty">Sin sesiones. Abre «Proyectos» para elegir una carpeta y crear la primera.</p>{/if}
    {#if waiting.length > 0}
      <div class="tree__wait">
        <h3 class="tree__sec" data-role="sec"><span>Te esperan</span><span class="num">{waiting.length}</span></h3>
        <ul class="proj__list">
          {#each waiting as s (s.id)}{@render sessionRow(s)}{/each}
        </ul>
      </div>
    {/if}
    {#if sessions.projects.length > 0}<h3 class="tree__sec" data-role="sec"><span>Proyectos</span><span class="num">{sessions.projects.length}</span></h3>{/if}
    {#each sessions.projects as project (project.path)}
      <div class="proj" data-role="proj">
        <div class="proj__bar">
          <button
            class="proj__head hv"
            type="button"
            aria-expanded={!collapsed[project.path]}
            onclick={() => (collapsed[project.path] = !collapsed[project.path])}
          >
            {#if collapsed[project.path]}<CaretRight size={12} weight="bold" aria-hidden="true" />{:else}<CaretDown size={12} weight="bold" aria-hidden="true" />{/if}
            <span class="proj__name" title="{project.name} · {project.path}">{project.name}</span>
            <span class="proj__count num" data-role="n">{project.sessions.length}</span>
          </button>
          <button class="btn btn--icon proj__add" type="button" aria-label="Nueva sesión en {project.name}" title="Nueva sesión en {project.name}" onclick={() => dialogs.open('launcher', { project: { path: project.path, name: project.name } })}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        {#if !collapsed[project.path]}
          <ul class="proj__list">
            {#each project.sessions.filter((s) => !waitingIds.has(s.id)) as s (s.id)}{@render sessionRow(s)}{/each}
            {#each missionsFor(sources, project.path) as m (m.id)}
              <li class="mis" data-role="row" data-tone={m.tone}>
                <button class="sess hv" data-role="row-main" type="button" title="{m.title}: {m.label}" onclick={() => void navigate('missions')}>
                  <span class="mis__glyph">{#await stateIcon then Icon}<Icon glyph={m.glyph} size={14} />{/await}</span>
                  <span class="sess__label">{m.title}</span>
                  <span class="sr-only">{m.label}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/each}
  </div>

  <div class="tree__foot" data-role="tree-foot"><Mascot {mood} {pose} size={footMascotSize(viewportHeight)} /></div>
</nav>

<style>
  @layer components {
    .tree { grid-area: tree; overflow: hidden; }
    .tree__brand { flex: none; display: flex; align-items: center; gap: var(--space-2); min-height: var(--tabs-h); padding: 0 var(--space-2) 0 var(--space-4); font-weight: 700; font-size: var(--fs-2); letter-spacing: var(--label-tracking); color: var(--brand-fg, var(--accent-text)); border-bottom: 1px solid var(--line); text-shadow: var(--glow, none); white-space: nowrap; }
    .tree__brand-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .tree__acts { flex: none; display: flex; gap: 2px; text-shadow: none; }
    .tree__act { width: 28px; height: 28px; }
    .sess, .proj__head { display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: 6px var(--space-2); border-radius: var(--btn-radius); text-align: left; }
    .sess[aria-current='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); font-weight: 600; }
    .tree__foot { flex: none; display: grid; place-items: center; padding: var(--space-2); border-top: 1px solid var(--line); }
    .tree__scroll { flex: 1 1 auto; min-height: 0; overflow-x: hidden; overflow-y: auto; padding: var(--space-2); }
    /* Rótulo de sección: lo urgente («Te esperan») separado de la lista por proyecto. */
    .tree__sec { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); margin: var(--space-2) var(--space-2) var(--space-1); font-size: var(--fs-1); font-weight: 600; color: var(--fg-subtle, var(--fg-muted)); text-transform: uppercase; letter-spacing: 0.06em; }
    .tree__sec:first-child { margin-top: var(--space-1); }
    .tree__wait { margin-bottom: var(--space-3); padding-bottom: var(--space-2); border-bottom: 1px solid var(--line); }
    .tree__wait .tree__sec { color: var(--warn); }
    .tree__wait .sess-item { box-shadow: inset 2px 0 0 var(--warn); }
    .tree__empty { padding: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .proj + .proj { margin-top: var(--space-3); }
    .proj__bar { display: flex; align-items: center; gap: 2px; }
    .proj__head { flex: 1; min-width: 0; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .proj__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .proj__count { color: var(--fg-subtle); }
    .proj__add { width: 24px; height: 24px; border-color: transparent; background: transparent; box-shadow: none; color: var(--fg-muted); }
    .proj__list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1px; margin-top: 2px; }
    .sess-item { position: relative; display: flex; align-items: center; border-radius: var(--btn-radius); }
    .sess { min-width: 0; font-size: var(--fs-2); }
    .mis { display: flex; }
    .mis__glyph { display: inline-grid; place-items: center; width: 20px; flex: none; color: var(--fg-muted); }
    .mis[data-tone='warn'] .mis__glyph { color: var(--warn); }
    .mis[data-tone='danger'] .mis__glyph { color: var(--danger); }
    .mis[data-tone='ok'] .mis__glyph { color: var(--ok); }
    .sess__text { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
    /* El estado nunca le gana el ancho al título: como mucho la mitad de la fila y su texto se recorta. */
    .sess :global(.status) { flex: 0 1 auto; min-width: 0; max-width: 50%; }
    .sess :global(.status__text) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sess__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* La que continúa a otra se subraya con punteado de acento; la relevada se atenúa. Solo líneas y opacidad, sin sombras. */
    .sess-item[data-relay='to'] .sess__label { text-decoration: underline dotted var(--accent); text-underline-offset: 3px; }
    .sess-item[data-relay='from'] .sess__label { opacity: 0.7; }
    .sess__act { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-1); color: var(--fg-muted); }
    .sess__act[data-status='waiting'] { color: var(--warn); }
    .sess-item[data-unseen='true'] .sess__act { color: var(--ok); }
    .sess[aria-current='true'] .sess__act { color: inherit; }
    .sess__acts { display: contents; }
    .sess__edit { position: absolute; right: 28px; width: 22px; height: 22px; border-color: transparent; background: var(--surface-1); box-shadow: none; color: var(--fg-muted); opacity: 0; }
    .sess-item:hover .sess__edit, .sess__edit:focus-visible { opacity: 1; }
    .sess__close { flex: none; width: 24px; height: 24px; border-color: transparent; background: transparent; box-shadow: none; color: var(--fg-muted); }
  }
</style>
