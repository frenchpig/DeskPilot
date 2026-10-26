<script lang="ts">
  import BookOpenText from 'phosphor-svelte/lib/BookOpenText';
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import ChartDonut from 'phosphor-svelte/lib/ChartDonut';
  import ChatsCircle from 'phosphor-svelte/lib/ChatsCircle';
  import Command from 'phosphor-svelte/lib/Command';
  import Palette from 'phosphor-svelte/lib/Palette';
  import { goToView } from '../../lib/stores/nav.ts';
  import { palette, prefs, sessions, settings } from '../../lib/stores/index.ts';
  import type { View } from '../../lib/stores/settings.svelte.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import type { AgentKind } from '../../lib/types.ts';
  import Mascot from './Mascot.svelte';
  import StatusMark from './StatusMark.svelte';

  const INITIAL: Record<AgentKind, string> = { claude: 'C', codex: 'X', cursor: 'U' };
  const AGENT_NAME: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex', cursor: 'Cursor' };
  const NAV: { view: View; label: string; icon: typeof ChatsCircle }[] = [
    { view: 'chat', label: 'Chat', icon: ChatsCircle },
    { view: 'usage', label: 'Uso', icon: ChartDonut },
    { view: 'docs', label: 'Docs', icon: BookOpenText },
    { view: 'appearance', label: 'Apariencia', icon: Palette },
  ];

  let collapsed = $state<Record<string, boolean>>({});
  const voice = $derived(themeById(prefs.skin).voice);
  const showMascot = $derived(prefs.skin === 'crt');
  const busy = $derived(sessions.active?.status === 'busy');
</script>

<nav class="tree pane" aria-label="Proyectos y sesiones">
  <div class="tree__brand">
    <span class="tree__brand-name">{voice.brand}</span>
  </div>

  <ul class="tree__nav" aria-label="Vistas">
    {#each NAV as n}
      <li>
        <button class="navbtn hv" type="button" aria-current={settings.view === n.view ? 'page' : undefined} onclick={() => void goToView(n.view)}>
          <n.icon size={16} weight={settings.view === n.view ? 'fill' : 'regular'} aria-hidden="true" />
          <span>{n.label}</span>
        </button>
      </li>
    {/each}
  </ul>

  <div class="tree__scroll">
    {#if sessions.projects.length === 0}<p class="tree__empty">Sin proyectos. Abre la paleta con Ctrl K para añadir uno.</p>{/if}
    {#each sessions.projects as project}
      <section class="proj">
        <button
          class="proj__head hv"
          type="button"
          aria-expanded={!collapsed[project.path]}
          onclick={() => (collapsed[project.path] = !collapsed[project.path])}
        >
          {#if collapsed[project.path]}<CaretRight size={12} weight="bold" aria-hidden="true" />{:else}<CaretDown size={12} weight="bold" aria-hidden="true" />{/if}
          <span class="proj__name">{project.name}</span>
          <span class="proj__count num">{project.sessions.length}</span>
        </button>
        {#if !collapsed[project.path]}
          <ul class="proj__list">
            {#each project.sessions as s (s.id)}
              <li>
                <button
                  class="sess hv"
                  type="button"
                  aria-current={sessions.activeId === s.id && settings.view === 'chat' ? 'true' : undefined}
                  onclick={() => { sessions.open(s.id); void goToView('chat'); }}
                >
                  <span class="agent-badge" title={AGENT_NAME[s.agent]}>{INITIAL[s.agent]}</span>
                  <span class="sess__label">{s.label}</span>
                  <StatusMark status={s.status} compact />
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/each}
  </div>

  <div class="tree__foot">
    {#if showMascot}<Mascot working={busy} />{/if}
    <button class="btn tree__palette" type="button" onclick={() => (palette.open = true)}>
      <Command size={14} aria-hidden="true" /><span>Comandos</span><span class="kbd">Ctrl K</span>
    </button>
  </div>
</nav>

<style>
  @layer components {
    .tree { grid-area: tree; overflow: hidden; }
    .tree__brand { flex: none; display: flex; align-items: center; min-height: var(--tabs-h); padding: 0 var(--space-4); font-weight: 700; font-size: var(--fs-2); letter-spacing: var(--label-tracking); color: var(--brand-fg, var(--accent-text)); border-bottom: 1px solid var(--line); text-shadow: var(--glow, none); white-space: nowrap; }
    .tree__nav { flex: none; display: grid; gap: 2px; padding: var(--space-2); border-bottom: 1px solid var(--line); }
    .navbtn, .sess, .proj__head { display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: 6px var(--space-2); border-radius: var(--btn-radius); text-align: left; }
    .navbtn { font-size: var(--fs-2); color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .navbtn[aria-current='page'], .sess[aria-current='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); font-weight: 600; }
    .tree__scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--space-2); }
    .tree__empty { padding: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .proj + .proj { margin-top: var(--space-3); }
    .proj__head { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .proj__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .proj__count { color: var(--fg-subtle); }
    .proj__list { display: grid; gap: 1px; margin-top: 2px; }
    .sess { font-size: var(--fs-2); }
    .sess__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tree__foot { flex: none; display: grid; gap: var(--space-2); justify-items: start; padding: var(--space-3); border-top: 1px solid var(--line); }
    .tree__palette { width: 100%; justify-content: flex-start; }
    .tree__palette .kbd { margin-left: auto; }
  }
</style>
