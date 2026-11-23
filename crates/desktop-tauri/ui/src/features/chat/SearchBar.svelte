<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import CaretUp from 'phosphor-svelte/lib/CaretUp';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import X from 'phosphor-svelte/lib/X';
  import { onDestroy, onMount } from 'svelte';
  import { chat, rt } from '../../lib/stores/index.ts';
  import { search } from './search.svelte.ts';

  let { session }: { session: string } = $props();

  const DEBOUNCE_MS = 220;
  let input = $state<HTMLInputElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  onMount(() => input?.focus());
  onDestroy(() => clearTimeout(timer));

  function run(value: string): void {
    clearTimeout(timer);
    timer = setTimeout(() => void search.search(rt().ipc, session, value, chat.slice(session).entries), DEBOUNCE_MS);
  }

  /** Enter y ↑ van a la coincidencia anterior (más antigua), ↓ a la siguiente; Esc cierra. */
  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); search.close(); }
    else if (e.key === 'ArrowUp' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); search.older(); }
    else if (e.key === 'ArrowDown' || (e.key === 'Enter' && e.shiftKey)) { e.preventDefault(); search.newer(); }
  }
</script>

<div class="sbar2" data-role="searchbar" role="search" aria-label="Buscar en la conversación">
  <MagnifyingGlass size={16} aria-hidden="true" />
  <input
    class="sbar2__input"
    type="search"
    aria-label="Texto a buscar"
    placeholder="Buscar en la conversación"
    autocomplete="off"
    spellcheck="false"
    bind:this={input}
    value={search.query}
    oninput={(e) => run(e.currentTarget.value)}
    {onkeydown}
  />
  <span class="sbar2__count num" role="status" aria-live="polite">
    {#if search.loading}Buscando…
    {:else if search.query.trim() && search.total === 0}Sin coincidencias
    {:else if search.total > 0}{search.index + 1} de {search.total}{/if}
  </span>
  {#if search.error}<span class="chip" data-tone="warn" title={search.error}>local</span>{/if}
  <button class="btn btn--icon" type="button" aria-label="Coincidencia anterior" disabled={search.total === 0} onclick={() => search.older()}><CaretUp size={14} aria-hidden="true" /></button>
  <button class="btn btn--icon" type="button" aria-label="Coincidencia siguiente" disabled={search.total === 0} onclick={() => search.newer()}><CaretDown size={14} aria-hidden="true" /></button>
  <button class="btn btn--icon" type="button" aria-label="Cerrar la búsqueda" onclick={() => search.close()}><X size={14} aria-hidden="true" /></button>
</div>

<style>
  @layer components {
    .sbar2 { flex: none; display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--line); color: var(--fg-muted); }
    .sbar2__input { flex: 1; min-width: 0; min-height: var(--control-h); padding: 0 var(--space-3); color: var(--fg); background: var(--field-bg); border: var(--field-border); border-radius: var(--btn-radius); font-size: var(--fs-3); }
    .sbar2__input:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
    .sbar2__input::placeholder { color: var(--fg-subtle); opacity: 1; }
    .sbar2__count { min-width: 9ch; font-size: var(--fs-1); white-space: nowrap; }
  }
</style>
