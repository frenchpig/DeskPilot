<script lang="ts">
  import Command from 'phosphor-svelte/lib/Command';
  import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
  import { connection, palette, prefs, sessions, settings } from '../../lib/stores/index.ts';
  import { themeById } from '../../lib/theme/registry.ts';
  import Mascot from './Mascot.svelte';
  import { mascotChoice } from './mascot-choice.svelte.ts';
  import { mascotKind, narratesTool } from './mascot-choice.ts';
  import { mascotState } from './mascot.ts';
  import { liveActivity } from '../chat/live-activity.ts';
  import { railMascotSize, splitRailViews } from './rail.ts';
  import { sessionPhase } from './phase.ts';
  import { allViews, navigate } from './registry.ts';
  import { endTone } from './session-end.ts';

  /** Vistas de trabajo arriba; ajustes y apariencia al pie, junto a la paleta. */
  const groups = splitRailViews(allViews().filter((v) => v.nav !== false));

  let viewportHeight = $state(typeof innerHeight === 'number' ? innerHeight : Infinity);
  const mascotSize = $derived(railMascotSize(viewportHeight));
  /** Estado de la mascota: el de la sesión activa corregido por lo pendiente («esperando», no «trabajando»). */
  const mascot = $derived(mascotState(
    sessions.active ? sessionPhase(sessions.active.id, sessions.active.status) : undefined, connection.online, endTone(sessions.active?.end_reason),
  ));
  /** Pose de la herramienta en curso; solo la usan las figuras que la narran (la pinza). */
  const pose = $derived(
    narratesTool(mascotKind(prefs.skin, themeById(prefs.skin).mascot, mascotChoice.picks)) ? (liveActivity(sessions.active?.id ?? null)?.pose ?? null) : null,
  );
</script>

<svelte:window bind:innerHeight={viewportHeight} />

<nav class="rail pane" aria-label="Vistas">
  <button
    class="rail__btn rail__toggle hv"
    type="button"
    aria-label="Panel de sesiones"
    title="Panel de sesiones ({settings.keymap.label('toggle_tree')})"
    aria-expanded={settings.treeOpen}
    aria-controls="shell-tree"
    onclick={() => (settings.treeOpen = !settings.treeOpen)}
  >
    <SidebarSimple size={18} weight={settings.treeOpen ? 'fill' : 'regular'} aria-hidden="true" />
  </button>

  <ul class="rail__list">
    {#each groups.main as v (v.id)}
      {@const on = settings.view === v.id}
      <li>
        <button class="rail__btn hv" type="button" aria-current={on ? 'page' : undefined} aria-label={v.title} title={v.title} onclick={() => void navigate(v.id)}>
          {#if v.icon}{@const Icon = v.icon}<Icon size={20} weight={on ? 'fill' : 'regular'} aria-hidden="true" />{/if}
          <span class="rail__label" aria-hidden="true">{v.short ?? v.title}</span>
        </button>
      </li>
    {/each}
  </ul>

  <div class="rail__foot">
    <ul class="rail__list">
      {#each groups.foot as v (v.id)}
        {@const on = settings.view === v.id}
        <li>
          <button class="rail__btn hv" type="button" aria-current={on ? 'page' : undefined} aria-label={v.title} title={v.title} onclick={() => void navigate(v.id)}>
            {#if v.icon}{@const Icon = v.icon}<Icon size={20} weight={on ? 'fill' : 'regular'} aria-hidden="true" />{/if}
          </button>
        </li>
      {/each}
      <li>
        <button class="rail__btn hv" type="button" aria-label="Comandos" title="Comandos (Ctrl K)" onclick={() => (palette.open = true)}>
          <Command size={20} aria-hidden="true" />
        </button>
      </li>
    </ul>
    {#if mascotSize !== 'none'}<div class="rail__mascot"><Mascot mood={mascot} {pose} size={mascotSize} /></div>{/if}
  </div>
</nav>

<style>
  @layer components {
    .rail { grid-area: rail; align-items: center; gap: var(--space-2); padding: var(--space-2) 0; overflow: hidden; }
    .rail__list { display: grid; gap: 2px; justify-items: center; width: 100%; }
    .rail__list li { width: 100%; display: grid; justify-items: center; }
    .rail__btn {
      position: relative; display: grid; place-items: center; align-content: center; gap: 2px;
      width: calc(var(--rail-w) - var(--space-2)); min-height: 40px; padding: 4px 0;
      border-radius: var(--btn-radius); color: var(--fg-muted);
    }
    .rail__btn[aria-current='page'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); }
    .rail__btn[aria-current='page']::before {
      content: ''; position: absolute; left: calc(-1 * var(--space-1) + 1px); top: 8px; bottom: 8px; width: 3px;
      border-radius: 2px; background: var(--accent);
    }
    .rail__label {
      max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-size: 10px; line-height: 1.2; text-transform: var(--label-transform); letter-spacing: 0;
    }
    .rail__toggle { min-height: 36px; padding-bottom: var(--space-2); border-bottom: 1px solid var(--line); border-radius: 0; }
    .rail__foot { margin-top: auto; display: grid; gap: var(--space-2); justify-items: center; width: 100%; }
    .rail__mascot { display: grid; place-items: center; width: 100%; padding-top: var(--space-2); border-top: 1px solid var(--line); }
  }
  @media (max-height: 719px) {
    .rail__label { display: none; }
    .rail__btn { min-height: 34px; }
  }
</style>
