<script lang="ts">
  import Globe from 'phosphor-svelte/lib/Globe';
  import Gear from 'phosphor-svelte/lib/Gear';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Terminal from 'phosphor-svelte/lib/Terminal';
  import TreeStructure from 'phosphor-svelte/lib/TreeStructure';
  import type { ActionKind } from './model.ts';

  interface Props {
    kind: ActionKind;
    /** Muestra la etiqueta de cinco letras junto al icono. */
    tag?: boolean;
  }
  let { kind, tag = false }: Props = $props();

  /** Etiquetas como en `kind_style` de `boxes.rs`. */
  const TAGS: Record<ActionKind, string> = { Edit: 'EDIT', Shell: 'EXEC', Search: 'SCAN', Spawn: 'SPAWN', Web: 'WEB', Other: 'SYS' };
  const NAMES: Record<ActionKind, string> = { Edit: 'edición', Shell: 'comando', Search: 'búsqueda', Spawn: 'subagente', Web: 'web', Other: 'sistema' };
</script>

<span class="kind" data-kind={kind} title={NAMES[kind]}>
  {#if kind === 'Edit'}<PencilSimple size={13} aria-hidden="true" />
  {:else if kind === 'Shell'}<Terminal size={13} aria-hidden="true" />
  {:else if kind === 'Search'}<MagnifyingGlass size={13} aria-hidden="true" />
  {:else if kind === 'Spawn'}<TreeStructure size={13} aria-hidden="true" />
  {:else if kind === 'Web'}<Globe size={13} aria-hidden="true" />
  {:else}<Gear size={13} aria-hidden="true" />{/if}
  {#if tag}<span class="kind__tag">{TAGS[kind]}</span>{:else}<span class="sr-only">{NAMES[kind]}</span>{/if}
</span>

<style>
  @layer components {
    .kind { --kind-color: var(--fg-muted); display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--kind-color); }
    .kind[data-kind='Edit'] { --kind-color: var(--warn); }
    .kind[data-kind='Shell'], .kind[data-kind='Web'] { --kind-color: var(--info); }
    .kind[data-kind='Search'] { --kind-color: var(--ok); }
    .kind[data-kind='Spawn'] { --kind-color: var(--accent-text); }
    .kind__tag { font-size: var(--fs-1); font-weight: 600; letter-spacing: 0.04em; }
  }
</style>
