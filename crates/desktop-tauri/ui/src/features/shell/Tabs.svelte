<script lang="ts">
  import Plus from 'phosphor-svelte/lib/Plus';
  import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
  import X from 'phosphor-svelte/lib/X';
  import { flip } from '../../lib/motion/flip.ts';
  import { sessions, settings } from '../../lib/stores/index.ts';
  import { dialogs } from './dialogs.svelte.ts';
  import { navigate } from './registry.ts';
  import StatusMark from './StatusMark.svelte';

  let list = $state<HTMLUListElement>();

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

<div class="tabs">
  <ul class="tabs__list" aria-label="Sesiones abiertas" bind:this={list} use:flip={sessions.openTabs.join()}>
    {#each sessions.tabs as s (s.id)}
      <li class="tab" data-flip={s.id} data-active={sessions.activeId === s.id}>
        <button
          class="tab__main hv"
          type="button"
          aria-current={sessions.activeId === s.id ? 'true' : undefined}
          title="Doble clic para renombrar"
          onclick={() => { sessions.open(s.id); void navigate('chat'); }}
          ondblclick={() => dialogs.open('rename', { session: s.id })}
        >
          <StatusMark status={s.status} compact />
          <span class="tab__label">{s.label}</span>
        </button>
        <button class="tab__close hv" type="button" aria-label="Ocultar la pestaña {s.label}" title="Ocultar pestaña (la sesión sigue en el servicio)" onclick={() => sessions.close(s.id)}>
          <X size={12} weight="bold" aria-hidden="true" />
        </button>
      </li>
    {/each}
  </ul>
  <button class="btn btn--icon" type="button" aria-label="Nueva sesión" title="Nueva sesión" onclick={newTab}>
    <Plus size={16} aria-hidden="true" />
  </button>
  <button class="btn btn--icon tabs__side" type="button" aria-label="Mostrar u ocultar el panel lateral" aria-pressed={settings.sideOpen} onclick={() => (settings.sideOpen = !settings.sideOpen)}>
    <SidebarSimple size={16} aria-hidden="true" />
  </button>
</div>

<style>
  @layer components {
    .tabs { flex: none; display: flex; align-items: center; gap: var(--space-2); min-height: var(--tabs-h); padding: 0 var(--space-2); border-bottom: 1px solid var(--line); }
    .tabs__list { flex: 1; min-width: 0; display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; }
    /* Las pestañas se comprimen (con elipsis) hasta un mínimo legible y solo entonces desbordan: nunca queda una cortada a media palabra. */
    .tab { position: relative; display: inline-flex; align-items: center; flex: 0 1 220px; min-width: 112px; border-radius: var(--btn-radius); color: var(--fg-muted); }
    .tab[data-active='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); font-weight: 600; }
    .tab__main { display: inline-flex; flex: 1; align-items: center; gap: var(--space-2); min-width: 0; height: 32px; padding: 0 4px 0 var(--space-3); border-radius: inherit; font-size: var(--fs-2); }
    .tab__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tab__close { display: inline-grid; place-items: center; width: 24px; height: 24px; margin-right: 4px; border-radius: var(--chip-radius); color: inherit; opacity: 0.75; }
    .tab__close:hover { opacity: 1; }
  }
</style>
