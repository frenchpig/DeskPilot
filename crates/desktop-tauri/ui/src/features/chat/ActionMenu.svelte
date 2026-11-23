<script module lang="ts">
  import type { Component } from 'svelte';

  export interface ActionItem {
    id: string;
    label: string;
    icon: Component<{ size?: number; 'aria-hidden'?: 'true' }>;
    /** Atajo que se muestra a la derecha. */
    hint?: string;
    /** Motivo por el que no está disponible (se muestra como título y el elemento queda atenuado, no oculto). */
    unavailable?: string;
    pressed?: boolean;
    run: () => void;
  }
</script>

<script lang="ts">
  import DotsThree from 'phosphor-svelte/lib/DotsThree';

  interface Props { label: string; items: ActionItem[] }
  let { label, items }: Props = $props();

  let open = $state(false);
  let active = $state(0);
  let root = $state<HTMLDivElement>();
  const id = `actions-${Math.random().toString(36).slice(2, 8)}`;

  function focusActive(): void {
    queueMicrotask(() => root?.querySelector<HTMLElement>('[role^="menuitem"][data-active="true"]')?.focus());
  }

  function show(): void {
    active = 0;
    open = true;
    focusActive();
  }

  function close(focusButton = true): void {
    open = false;
    if (focusButton) root?.querySelector<HTMLElement>('.actions__btn')?.focus();
  }

  function pick(item: ActionItem): void {
    close();
    item.run();
  }

  function onkeydown(e: KeyboardEvent): void {
    if (!open) return;
    const last = Math.max(items.length - 1, 0);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); active = active >= last ? 0 : active + 1; focusActive(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = active <= 0 ? last : active - 1; focusActive(); }
    else if (e.key === 'Home') { e.preventDefault(); active = 0; focusActive(); }
    else if (e.key === 'End') { e.preventDefault(); active = last; focusActive(); }
    else if (e.key === 'Tab') close(false);
  }

  function onfocusout(e: FocusEvent): void {
    if (open && !root?.contains(e.relatedTarget as Node | null)) open = false;
  }
</script>

<!-- El teclado del menú se gestiona en el contenedor; los elementos interactivos son los botones. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="actions" data-role="menuwrap" bind:this={root} {onkeydown} {onfocusout}>
  <button class="btn btn--icon actions__btn" type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={label} title={label} onclick={() => (open ? close() : show())}>
    <DotsThree size={18} weight="bold" aria-hidden="true" />
  </button>
  {#if open}
    <ul class="actions__list pop" data-menu="more" {id} role="menu" aria-label={label}>
      {#each items as item, i (item.id)}
        {@const Icon = item.icon}
        <li role="none">
          <button
            class="actions__item hv"
            type="button"
            role={item.pressed === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.pressed}
            data-active={i === active}
            aria-disabled={item.unavailable ? 'true' : undefined}
            title={item.unavailable}
            tabindex={i === active ? 0 : -1}
            onclick={() => pick(item)}
            onpointermove={() => (active = i)}
          >
            <Icon size={16} aria-hidden="true" />
            <span class="actions__label">{item.label}</span>
            {#if item.hint}<span class="kbd">{item.hint}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  @layer components {
    .actions { position: relative; display: inline-flex; }
    .actions__list { position: absolute; top: calc(100% + 4px); right: 0; z-index: var(--z-popover); min-width: 240px; padding: var(--space-1); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 18px 50px -16px rgba(0, 0, 0, 0.6); }
    .actions__item { display: flex; align-items: center; gap: var(--space-3); width: 100%; padding: 6px var(--space-3); text-align: left; border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .actions__item[data-active='true'] { background: var(--sel-row-bg, var(--accent-soft)); color: var(--sel-row-fg, var(--fg)); }
    .actions__item[aria-disabled='true'] { color: var(--fg-subtle); }
    .actions__item[aria-checked='true'] { font-weight: 700; color: var(--accent-text); }
    .actions__label { flex: 1; min-width: 0; }
  }
</style>
