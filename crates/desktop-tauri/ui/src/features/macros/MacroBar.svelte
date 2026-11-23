<script lang="ts">
  import Eye from 'phosphor-svelte/lib/Eye';
  import Lightning from 'phosphor-svelte/lib/Lightning';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { macros } from './store.svelte.ts';
  import { macrosUi } from './ui.svelte.ts';

  /**
   * Chip «Macros» de la bandeja del chat: abre una lista con las macros del catálogo. Pulsar una la ejecuta; el ojo
   * abre su vista previa; el pie abre el gestor. Flechas y Home/End recorren la lista; Esc la cierra devolviendo el foco.
   */
  let open = $state(false);
  let root = $state<HTMLDivElement>();
  const listId = `mbar-${Math.random().toString(36).slice(2, 8)}`;

  /** Controles de la lista abierta, en orden visual. */
  function items(): HTMLElement[] {
    return [...(root?.querySelectorAll<HTMLElement>('.mbar__run, .mbar__peek, .mbar__manage') ?? [])];
  }

  function toggle(): void {
    open = !open;
    if (open) queueMicrotask(() => items()[0]?.focus());
  }

  function close(focusChip = true): void {
    open = false;
    if (focusChip) root?.querySelector<HTMLElement>('.mbar__chip')?.focus();
  }

  /** Ejecuta la macro y cierra la lista. */
  function run(id: string): void {
    close(false);
    void macrosUi.start(id);
  }

  function peek(id: string): void {
    close(false);
    dialogs.open('macro-preview', { id });
  }

  function manage(): void {
    close(false);
    macrosUi.openEditor();
  }

  function onkeydown(e: KeyboardEvent): void {
    if (!open) return;
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); list[(at + 1) % list.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(at - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); list.at(-1)?.focus(); }
    else if (e.key === 'Tab') close(false);
  }

  function onfocusout(e: FocusEvent): void {
    if (open && !root?.contains(e.relatedTarget as Node | null)) open = false;
  }
</script>

<!-- El teclado de la lista se gestiona en el contenedor; los elementos interactivos son los botones. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mbar" bind:this={root} {onkeydown} {onfocusout}>
  <button
    class="btn mbar__chip"
    type="button"
    aria-haspopup="true"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    title="Macros: recetas con nombre (también en Ctrl K)"
    onclick={toggle}
  >
    <Lightning size={14} aria-hidden="true" />Macros
  </button>
  {#if open}
    <div class="mbar__list pop" id={listId} role="group" aria-label="Macros">
      <ul class="mbar__items">
        {#each macros.list as macro (macro.id)}
          <li class="mbar__row">
            <button class="mbar__run hv" type="button" onclick={() => run(macro.id)} disabled={macrosUi.running}>
              <span class="mbar__name">{macro.name}{#if macro.origin === 'custom'} <span class="mbar__own">propia</span>{/if}</span>
              {#if macro.description}<span class="mbar__desc">{macro.description}</span>{/if}
            </button>
            <button class="btn btn--icon mbar__peek" type="button" aria-label="Vista previa de {macro.name}" title="Vista previa" onclick={() => peek(macro.id)}><Eye size={14} aria-hidden="true" /></button>
          </li>
        {/each}
      </ul>
      <button class="mbar__manage hv" type="button" onclick={manage}>Gestionar macros…</button>
    </div>
  {/if}
</div>

<style>
  @layer components {
    .mbar { position: relative; flex: none; display: inline-flex; }
    .mbar__chip { display: inline-flex; align-items: center; gap: var(--space-1); min-height: 0; height: 26px; padding-inline: var(--space-3); font-size: var(--fs-1); }
    .mbar__chip[aria-expanded='true'] { border-color: var(--accent); color: var(--accent-text); }
    .mbar__list { position: absolute; bottom: calc(100% + 4px); left: 0; z-index: var(--z-popover); width: min(380px, calc(100vw - 32px)); max-height: 50vh; overflow-y: auto; padding: var(--space-1); display: grid; gap: var(--space-1); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: 0 18px 50px -16px rgba(0, 0, 0, 0.6); }
    .mbar__items { margin: 0; padding: 0; list-style: none; display: grid; gap: 1px; }
    .mbar__row { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: var(--space-1); }
    .mbar__run { display: grid; gap: 1px; min-width: 0; padding: 6px var(--space-3); text-align: left; border-radius: var(--btn-radius); font-size: var(--fs-2); }
    .mbar__name { font-weight: 600; }
    .mbar__own { font-size: var(--fs-1); font-weight: 400; color: var(--fg-muted); }
    .mbar__desc { font-size: var(--fs-1); color: var(--fg-muted); }
    .mbar__run:focus-visible, .mbar__run:hover, .mbar__manage:focus-visible, .mbar__manage:hover { background: var(--sel-row-bg, var(--accent-soft)); color: var(--sel-row-fg, var(--fg)); }
    .mbar__run:focus-visible .mbar__desc, .mbar__run:hover .mbar__desc { color: inherit; opacity: 0.85; }
    .mbar__manage { padding: 6px var(--space-3); text-align: left; border-top: 1px solid var(--line); border-radius: var(--btn-radius); font-size: var(--fs-2); color: var(--fg-muted); }
  }
</style>
