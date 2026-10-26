<script lang="ts">
  import Check from 'phosphor-svelte/lib/Check';
  import Globe from 'phosphor-svelte/lib/Globe';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import TerminalWindow from 'phosphor-svelte/lib/TerminalWindow';
  import TreeStructure from 'phosphor-svelte/lib/TreeStructure';
  import Wrench from 'phosphor-svelte/lib/Wrench';
  import X from 'phosphor-svelte/lib/X';
  import type { ToolKind, ToolStatus } from '../../lib/types.ts';

  interface Props { name: string; label: string; kind: ToolKind; status: ToolStatus; detail: string }
  let { name, label, kind, status, detail }: Props = $props();

  const ICONS = { Search: MagnifyingGlass, Edit: PencilSimple, Shell: TerminalWindow, Spawn: TreeStructure, Web: Globe, Other: Wrench } as const;
  const Icon = $derived(ICONS[kind]);
  const STATUS_LABEL: Record<ToolStatus, string> = { Running: 'en curso', Done: 'listo', Failed: 'falló' };
</script>

<div class="tool" data-status={status}>
  <div class="tool__line">
    <span class="tool__kind"><Icon size={15} weight="regular" aria-hidden="true" /></span>
    <span class="tool__name">{name}</span>
    <span class="tool__label" title={label}>{label}</span>
    <span class="tool__state" data-status={status}>
      {#if status === 'Running'}<span class="tool__spin" aria-hidden="true"></span>
      {:else if status === 'Done'}<Check size={14} weight="bold" aria-hidden="true" />
      {:else}<X size={14} weight="bold" aria-hidden="true" />{/if}
      <span class="tool__state-text">{STATUS_LABEL[status]}</span>
    </span>
  </div>
  {#if detail}<pre class="tool__detail">{detail}</pre>{/if}
</div>

<style>
  @layer components {
    .tool { margin: 0 var(--space-5); padding: 6px var(--space-3); background: var(--tool-bg); border: 1px solid var(--line); border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .tool__line { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .tool__kind { display: inline-flex; color: var(--fg-muted); }
    .tool__name { font-weight: 600; color: var(--fg); flex: none; }
    .tool__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-muted); font-family: var(--font-mono); font-size: var(--fs-1); }
    .tool__state { display: inline-flex; align-items: center; gap: 4px; flex: none; font-size: var(--fs-1); color: var(--fg-muted); }
    .tool__state[data-status='Done'] { color: var(--ok); }
    .tool__state[data-status='Failed'] { color: var(--danger); }
    .tool__state[data-status='Running'] { color: var(--accent-text); }
    .tool__spin { width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: tool-spin 0.9s linear infinite; }
    @keyframes tool-spin { to { transform: rotate(360deg); } }
    .tool__detail { margin-top: 6px; padding: var(--space-2) var(--space-3); overflow-x: auto; font-size: var(--fs-1); line-height: 1.5; color: var(--danger); background: var(--code-bg); border-radius: calc(var(--btn-radius) / 2); white-space: pre-wrap; }
  }
</style>
