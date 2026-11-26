<script lang="ts">
  import X from 'phosphor-svelte/lib/X';
  import type { Snippet } from 'svelte';

  interface Props {
    open: boolean;
    title: string;
    /** Se llama al cerrar con Esc, con el botón o pulsando fuera. */
    onclose: () => void;
    /** Acciones a la derecha del título. */
    actions?: Snippet;
    /** Teclas propias del diálogo (recibe las pulsadas con el foco dentro, también en el encabezado). */
    onkeydown?: (e: KeyboardEvent) => void;
    children: Snippet;
    /** Nombre del diálogo en el vocabulario del revamp (`data-dialog`): `swarm`, `worktrees`… */
    name?: string;
  }
  let { open, title, onclose, actions, onkeydown, children, name }: Props = $props();

  let dialog = $state<HTMLDialogElement>();
  const uid = $props.id();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog class="dlg pop" data-dialog={name} bind:this={dialog} aria-labelledby="{uid}-title" {onclose} {onkeydown} onclick={(e) => { if (e.target === dialog) onclose(); }}>
  <header class="dlg__head" data-role="dialog-head">
    <h2 class="dlg__title" id="{uid}-title">{title}</h2>
    <div class="dlg__actions">
      {@render actions?.()}
      <button class="btn btn--icon" type="button" aria-label="Cerrar" onclick={onclose}><X size={16} aria-hidden="true" /></button>
    </div>
  </header>
  <!-- La región con scroll necesita foco de teclado para poder leerse sin ratón. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="dlg__body" data-role="dialog-body" role="region" aria-label={title} tabindex="0">{#if open}{@render children()}{/if}</div>
</dialog>

<style>
  @layer components {
    .dlg { position: fixed; inset: 8vh 0 auto; margin: 0 auto; width: min(760px, calc(100vw - 32px)); max-height: 84vh; padding: 0; color: var(--fg); background: var(--dlg-bg, var(--popover-bg, var(--surface-2))); border: var(--dlg-border, 1px solid var(--line-strong)); border-radius: var(--pane-radius); box-shadow: var(--dlg-shadow, 0 30px 80px -20px rgba(0, 0, 0, 0.6)); backdrop-filter: var(--dlg-filter, none); overflow: hidden; }
    .dlg[open] { display: flex; flex-direction: column; }
    .dlg::backdrop { background: var(--scrim, rgba(0, 0, 0, 0.5)); }
    .dlg__head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); flex: none; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4); border-bottom: 1px solid var(--line); }
    .dlg__title { font-size: var(--fs-3); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); color: var(--title-fg, var(--fg)); }
    .dlg__actions { display: flex; align-items: center; gap: var(--space-2); }
    .dlg__body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--space-4); }
  }
</style>
