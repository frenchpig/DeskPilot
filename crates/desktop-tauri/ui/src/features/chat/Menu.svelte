<script module lang="ts">
  export interface MenuItem {
    id: string;
    label: string;
    detail?: string;
  }
</script>

<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import Check from 'phosphor-svelte/lib/Check';
  import type { Component, Snippet } from 'svelte';

  interface Props {
    /** Texto accesible del botón (lo que hace el menú). */
    label: string;
    /** Valor vigente que se muestra en el botón. */
    current: string;
    items: MenuItem[];
    /** `id` del elemento vigente (se marca). */
    selected?: string;
    onpick: (id: string) => void;
    icon?: Component<{ size?: number; 'aria-hidden'?: 'true' }>;
    disabled?: boolean;
    /** Mensaje cuando no hay elementos. */
    empty?: string;
    /** Atajo que abre el menú, para el título del botón. */
    hint?: string;
    footer?: Snippet;
    /** Nombre del menú en el vocabulario del revamp (`data-menu`): `model`, `mode`… */
    name?: string;
  }
  let { label, current, items, selected, onpick, icon, disabled = false, empty = 'Sin opciones disponibles.', hint, footer, name }: Props = $props();

  let open = $state(false);
  let active = $state(0);
  let root = $state<HTMLDivElement>();
  const id = `menu-${Math.random().toString(36).slice(2, 8)}`;

  /** Abre el menú con el elemento vigente resaltado. */
  export function show(): void {
    if (disabled) return;
    active = Math.max(0, items.findIndex((i) => i.id === selected));
    open = true;
    queueMicrotask(() => root?.querySelector<HTMLElement>('[role="menuitemradio"][data-active="true"]')?.focus());
  }

  function close(focusButton = true): void {
    open = false;
    if (focusButton) root?.querySelector<HTMLElement>('.menu__btn')?.focus();
  }

  function pick(item: MenuItem): void {
    close();
    onpick(item.id);
  }

  function onkeydown(e: KeyboardEvent): void {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % Math.max(items.length, 1); focusActive(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % Math.max(items.length, 1); focusActive(); }
    else if (e.key === 'Home') { e.preventDefault(); active = 0; focusActive(); }
    else if (e.key === 'End') { e.preventDefault(); active = Math.max(items.length - 1, 0); focusActive(); }
    else if (e.key === 'Tab') close(false);
  }

  function focusActive(): void {
    queueMicrotask(() => root?.querySelector<HTMLElement>('[role="menuitemradio"][data-active="true"]')?.focus());
  }

  function onfocusout(e: FocusEvent): void {
    if (open && !root?.contains(e.relatedTarget as Node | null)) open = false;
  }
</script>

<!-- El teclado del menú se gestiona en el contenedor; los elementos interactivos son los botones. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="menu" data-role="menuwrap" bind:this={root} {onkeydown} {onfocusout}>
  <button
    class="btn menu__btn"
    type="button"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls={id}
    aria-label="{label}: {current || 'sin valor'}"
    title={hint ? `${label} (${hint})` : label}
    {disabled}
    onclick={() => (open ? close() : show())}
  >
    {#if icon}{@const Icon = icon}<Icon size={14} aria-hidden="true" />{/if}
    <span class="menu__current">{current || '—'}</span>
    <CaretDown size={11} weight="bold" aria-hidden="true" />
  </button>
  {#if open}
    <ul class="menu__list pop" data-menu={name} id={id} role="menu" aria-label={label}>
      {#each items as item, i (item.id)}
        <li role="none">
          <button
            class="menu__item hv"
            type="button"
            role="menuitemradio"
            aria-checked={item.id === selected}
            data-active={i === active}
            tabindex={i === active ? 0 : -1}
            onclick={() => pick(item)}
            onpointermove={() => (active = i)}
          >
            <span class="menu__label">{#if item.id === selected}<Check size={12} weight="bold" aria-hidden="true" />{/if}{item.label}</span>
            {#if item.detail}<span class="menu__detail">{item.detail}</span>{/if}
          </button>
        </li>
      {:else}
        <li class="menu__empty" role="none">{empty}</li>
      {/each}
      {#if footer}<li role="none" class="menu__foot">{@render footer()}</li>{/if}
    </ul>
  {/if}
</div>

<style>
  @layer components {
    .menu { position: relative; display: inline-flex; }
    .menu__btn { max-width: 220px; }
    .menu__current { overflow: hidden; text-overflow: ellipsis; }
    .menu__list { position: absolute; top: calc(100% + 4px); right: 0; z-index: var(--z-popover); min-width: 220px; max-width: 340px; max-height: 50vh; overflow-y: auto; padding: var(--space-1); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 18px 50px -16px rgba(0, 0, 0, 0.6); }
    .menu__item { display: grid; gap: 1px; width: 100%; padding: 6px var(--space-3); text-align: left; border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .menu__item[aria-checked='true'] { font-weight: 700; color: var(--accent-text); }
    .menu__label { display: inline-flex; align-items: center; gap: var(--space-1); }
    .menu__item[data-active='true'] { background: var(--sel-row-bg, var(--accent-soft)); color: var(--sel-row-fg, var(--fg)); }
    .menu__detail { font-size: var(--fs-1); color: var(--fg-muted); }
    .menu__item[data-active='true'] .menu__detail { color: inherit; opacity: 0.85; }
    .menu__empty { padding: var(--space-3); font-size: var(--fs-2); color: var(--fg-muted); }
    .menu__foot { padding: var(--space-2) var(--space-3); font-size: var(--fs-1); color: var(--fg-muted); border-top: 1px solid var(--line); }
  }
</style>
