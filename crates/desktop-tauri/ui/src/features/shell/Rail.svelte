<script lang="ts">
  import Command from 'phosphor-svelte/lib/Command';
  import SidebarSimple from 'phosphor-svelte/lib/SidebarSimple';
  import { palette, settings } from '../../lib/stores/index.ts';
  import { splitRailViews } from './rail.ts';
  import { allViews, navigate } from './registry.ts';

  /** Vistas de trabajo arriba; ajustes y apariencia al pie, junto a la paleta. La mascota vive al pie del árbol. */
  const groups = splitRailViews(allViews().filter((v) => v.nav !== false));
</script>

<nav class="rail pane" data-region="rail" aria-label="Vistas">
  <button
    class="rail__btn rail__toggle hv"
    type="button"
    aria-label="Panel de sesiones"
    title="Panel de sesiones ({settings.keymap.label('toggle_tree')})"
    aria-expanded={settings.treeShown}
    aria-controls="shell-tree"
    data-drawer-toggle="tree"
    onclick={() => settings.toggleTree()}
  >
    <SidebarSimple size={18} weight={settings.treeShown ? 'fill' : 'regular'} aria-hidden="true" />
  </button>

  <ul class="rail__list">
    {#each groups.main as v (v.id)}
      {@const on = settings.view === v.id}
      <li>
        <button class="rail__btn hv" type="button" aria-current={on ? 'page' : undefined} aria-label={v.title} title={v.title} data-nav={v.id} onclick={() => void navigate(v.id)}>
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
          <button class="rail__btn hv" type="button" aria-current={on ? 'page' : undefined} aria-label={v.title} title={v.title} data-nav={v.id} onclick={() => void navigate(v.id)}>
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
  }
  @media (max-height: 719px) {
    .rail__label { display: none; }
    .rail__btn { min-height: 34px; }
  }
</style>
