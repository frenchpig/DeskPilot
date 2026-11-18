<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import Command from 'phosphor-svelte/lib/Command';
  import FolderOpen from 'phosphor-svelte/lib/FolderOpen';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Plus from 'phosphor-svelte/lib/Plus';
  import X from 'phosphor-svelte/lib/X';
  import { chat, connection, interactions, palette, prefs, sessions, settings, unseen } from '../../lib/stores/index.ts';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import ThemedTitle from '../../lib/theme/ThemedTitle.svelte';
  import type { SessionSummary } from '../../lib/types.ts';
  import { sessionLine } from '../chat/activity.ts';
  import { liveActivity } from '../chat/live-activity.ts';
  import AgentMark from './AgentMark.svelte';
  import { agentLabel } from './agents.ts';
  import { dialogs } from './dialogs.svelte.ts';
  import Mascot from './Mascot.svelte';
  import { mascotChoice } from './mascot-choice.svelte.ts';
  import { mascotKind, narratesTool } from './mascot-choice.ts';
  import { mascotState } from './mascot.ts';
  import { onMount } from 'svelte';
  import PendingBadge from './PendingBadge.svelte';
  import { sessionPending, sessionPhase, shownPhase } from './phase.ts';
  import { endTone } from './session-end.ts';
  import { footMascotSize } from './layout.ts';
  import { allViews, navigate } from './registry.ts';
  import StatusMark from './StatusMark.svelte';
  import { missionsFor, treeSources } from './tree-extras.ts';

  /** Los iconos de estado se cargan al pintar la primera misión: no pesan en el JS inicial. */
  const stateIcon = import('../../lib/ui/StateIcon.svelte').then((m) => m.default);

  const sources = treeSources();
  onMount(() => void Promise.all(sources.map((s) => s.load())));

  const NAV = allViews().filter((v) => v.nav !== false);

  let collapsed = $state<Record<string, boolean>>({});
  let viewportHeight = $state(typeof innerHeight === 'number' ? innerHeight : Infinity);
  /** La mascota del pie cede altura a la lista de sesiones cuando la ventana es baja. */
  const footSize = $derived(footMascotSize(viewportHeight));
  const voice = $derived(activeVoice());
  /** Estado de la mascota del pie: el de la sesión activa corregido por lo pendiente («esperando», no «trabajando»). */
  const mascot = $derived(mascotState(
    sessions.active ? sessionPhase(sessions.active.id, sessions.active.status) : undefined, connection.online, endTone(sessions.active?.end_reason),
  ));
  /** Pose de la herramienta en curso de la sesión activa; en el pie solo la usan las figuras que la narran (la pinza). */
  const pose = $derived(
    narratesTool(mascotKind(prefs.skin, themeById(prefs.skin).mascot, mascotChoice.picks)) ? (liveActivity(sessions.active?.id ?? null)?.pose ?? null) : null,
  );

  function open(id: string): void {
    sessions.open(id);
    void navigate('chat');
  }

  /** Acción actual de una sesión (también las que no están a la vista), con lo que se conozca de su conversación. */
  function lineOf(s: SessionSummary): string {
    const slice = chat.has(s.id) ? chat.slice(s.id) : null;
    return sessionLine({
      entries: slice?.entries ?? [], streaming: (slice?.streaming.length ?? 0) > 0, thinking: (slice?.thinking.length ?? 0) > 0,
      status: s.status, head: interactions.head(s.id), agents: s.active_agents, unseen: unseen.has(s.id), end: s,
    });
  }

</script>

<svelte:window bind:innerHeight={viewportHeight} />

<nav class="tree pane" aria-label="Proyectos y sesiones">
  <div class="tree__brand">
    <span class="tree__brand-name"><ThemedTitle text={voice.brand} /></span>
  </div>

  <ul class="tree__nav" aria-label="Vistas">
    {#each NAV as n (n.id)}
      <li>
        <button class="navbtn hv" type="button" aria-current={settings.view === n.id ? 'page' : undefined} onclick={() => void navigate(n.id)}>
          {#if n.icon}{@const Icon = n.icon}<Icon size={16} weight={settings.view === n.id ? 'fill' : 'regular'} aria-hidden="true" />{/if}
          <span>{n.title}</span>
        </button>
      </li>
    {/each}
  </ul>

  <div class="tree__tools">
    <button class="btn tree__tool" type="button" onclick={() => dialogs.open('projects')}><FolderOpen size={14} aria-hidden="true" /><span>Proyectos</span></button>
  </div>

  <div class="tree__scroll">
    {#if sessions.projects.length === 0}<p class="tree__empty">Sin sesiones. Abre «Proyectos» para elegir una carpeta y crear la primera.</p>{/if}
    {#each sessions.projects as project (project.path)}
      <section class="proj" aria-label="Proyecto {project.name}">
        <div class="proj__bar">
          <button
            class="proj__head hv"
            type="button"
            aria-expanded={!collapsed[project.path]}
            onclick={() => (collapsed[project.path] = !collapsed[project.path])}
          >
            {#if collapsed[project.path]}<CaretRight size={12} weight="bold" aria-hidden="true" />{:else}<CaretDown size={12} weight="bold" aria-hidden="true" />{/if}
            <span class="proj__name" title="{project.name} · {project.path}">{project.name}</span>
            <span class="proj__count num">{project.sessions.length}</span>
          </button>
          <button class="btn btn--icon proj__add" type="button" aria-label="Nueva sesión en {project.name}" title="Nueva sesión en {project.name}" onclick={() => dialogs.open('launcher', { project: { path: project.path, name: project.name } })}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        {#if !collapsed[project.path]}
          <ul class="proj__list">
            {#each project.sessions as s (s.id)}
              {@const line = lineOf(s)}
              {@const pending = sessionPending(s.id, s.status)}
              {@const phase = shownPhase(s.id, s.status)}
              {@const ready = pending === 0 && unseen.has(s.id)}
              <li class="sess-item" data-unseen={ready}>
                <button
                  class="sess hv"
                  type="button"
                  aria-current={sessions.activeId === s.id && settings.view === 'chat' ? 'true' : undefined}
                  title={line ? `${s.label} · ${s.project}\n${line}` : `${s.label} · ${s.project}`}
                  onclick={() => open(s.id)}
                >
                  <span class="agent-badge" title={agentLabel(s.agent)}><AgentMark agent={s.agent} /></span>
                  <span class="sess__text">
                    <span class="sess__label">{s.label}</span>
                    {#if line}<span class="sess__act" data-status={phase}>{line}</span>{/if}
                  </span>
                  {#if ready}<span class="chip" data-tone="ok" aria-label="Listo para ver">Listo</span>{/if}
                  <PendingBadge count={pending} />
                  <StatusMark status={phase} agents={s.active_agents} end={s} compact />
                </button>
                <button class="btn btn--icon sess__edit" type="button" aria-label="Renombrar {s.label}" title="Renombrar" onclick={() => dialogs.open('rename', { session: s.id })}>
                  <PencilSimple size={12} aria-hidden="true" />
                </button>
                <button class="btn btn--icon sess__close" type="button" aria-label="Cerrar sesión {s.label}" title="Cerrar sesión" onclick={() => dialogs.open('close', { session: s.id })}>
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            {/each}
            {#each missionsFor(sources, project.path) as m (m.id)}
              <li class="mis" data-tone={m.tone}>
                <button class="sess hv" type="button" title="{m.title}: {m.label}" onclick={() => void navigate('missions')}>
                  <span class="mis__glyph">{#await stateIcon then Icon}<Icon glyph={m.glyph} size={14} />{/await}</span>
                  <span class="sess__label">{m.title}</span>
                  <span class="sr-only">{m.label}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/each}
  </div>

  <div class="tree__foot" data-mascot={footSize}>
    {#if footSize !== 'none'}<Mascot mood={mascot} {pose} size={footSize} />{/if}
    <button class="btn tree__palette" type="button" onclick={() => (palette.open = true)}>
      <Command size={14} aria-hidden="true" /><span>Comandos</span><span class="kbd">Ctrl K</span>
    </button>
  </div>
</nav>

<style>
  @layer components {
    .tree { grid-area: tree; overflow: hidden; }
    .tree__brand { flex: none; display: flex; align-items: center; min-height: var(--tabs-h); padding: 0 var(--space-4); font-weight: 700; font-size: var(--fs-2); letter-spacing: var(--label-tracking); color: var(--brand-fg, var(--accent-text)); border-bottom: 1px solid var(--line); text-shadow: var(--glow, none); white-space: nowrap; }
    .tree__nav { flex: 0 1 auto; min-height: 0; overflow: hidden auto; scrollbar-width: thin; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 2px; padding: var(--space-2); border-bottom: 1px solid var(--line); }
    .navbtn, .sess, .proj__head { display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: 6px var(--space-2); border-radius: var(--btn-radius); text-align: left; }
    .navbtn { font-size: var(--fs-2); color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .navbtn[aria-current='page'], .sess[aria-current='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); font-weight: 600; }
    .tree__tools { flex: none; padding: var(--space-2); border-bottom: 1px solid var(--line); }
    .tree__tool { width: 100%; justify-content: flex-start; }
    .tree__scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--space-2); }
    /* Con sesiones, la lista conserva un mínimo (≈3 filas) antes de que el menú de vistas ceda; sin sesiones no reserva altura y el menú se ve entero. */
    .tree__scroll:has(.sess-item) { flex-basis: 13rem; min-height: 13rem; }
    .tree__empty { padding: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .proj + .proj { margin-top: var(--space-3); }
    .proj__bar { display: flex; align-items: center; gap: 2px; }
    .proj__head { flex: 1; min-width: 0; font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .proj__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .proj__count { color: var(--fg-subtle); }
    .proj__add { width: 24px; height: 24px; border-color: transparent; background: transparent; box-shadow: none; color: var(--fg-muted); }
    .proj__list { display: grid; gap: 1px; margin-top: 2px; }
    .sess-item { position: relative; display: flex; align-items: center; border-radius: var(--btn-radius); }
    .sess { min-width: 0; font-size: var(--fs-2); }
    .mis { display: flex; }
    .mis__glyph { display: inline-grid; place-items: center; width: 20px; flex: none; color: var(--fg-muted); }
    .mis[data-tone='warn'] .mis__glyph { color: var(--warn); }
    .mis[data-tone='danger'] .mis__glyph { color: var(--danger); }
    .mis[data-tone='ok'] .mis__glyph { color: var(--ok); }
    .sess__text { flex: 1; min-width: 0; display: grid; }
    .sess__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sess__act { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-1); color: var(--fg-muted); }
    .sess__act[data-status='waiting'] { color: var(--warn); }
    .sess-item[data-unseen='true'] .sess__act { color: var(--ok); }
    .sess[aria-current='true'] .sess__act { color: inherit; }
    .sess__edit { position: absolute; right: 28px; width: 22px; height: 22px; border-color: transparent; background: var(--surface-1); box-shadow: none; color: var(--fg-muted); opacity: 0; }
    .sess-item:hover .sess__edit, .sess__edit:focus-visible { opacity: 1; }
    .sess__close { flex: none; width: 24px; height: 24px; border-color: transparent; background: transparent; box-shadow: none; color: var(--fg-muted); }
    .tree__foot { flex: none; display: grid; gap: var(--space-2); justify-items: center; padding: var(--space-3) var(--space-2) var(--space-2); border-top: 1px solid var(--line); }
    .tree__palette { width: 100%; justify-content: flex-start; }
    .tree__palette .kbd { margin-left: auto; }
  }

  /* Sin capa a propósito: las pieles reservan hueco para la mascota en el pie (`padding-top`) y esto debe ganarles. */
  .tree__foot[data-mascot='none'] { padding-top: var(--space-3); }
  .tree__foot[data-mascot='sm'] { padding-top: var(--space-5); }
  @media (max-height: 719px) {
    .tree .navbtn { padding-block: 3px; }
  }
</style>
