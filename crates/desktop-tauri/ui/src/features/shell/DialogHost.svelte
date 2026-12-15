<script lang="ts">
  import { dialogs } from './dialogs.svelte.ts';

  const top = $derived(dialogs.current);
</script>

<!--
  `#key` recrea el diálogo al cambiar de uno a otro dentro de un flujo (cada uno abre su propio <dialog> modal).
  Cada diálogo se carga la primera vez que se abre: ninguno pesa en el JS inicial.
-->
{#if top}
  {#key `${dialogs.stack.length}:${top.id}`}
    {#if top.id === 'projects'}{#await import('./ProjectPicker.svelte') then m}<m.default />{/await}
    {:else if top.id === 'path'}{#await import('./PathPickerDialog.svelte') then m}<m.default />{/await}
    {:else if top.id === 'github'}{#await import('./GithubImportDialog.svelte') then m}<m.default />{/await}
    {:else if top.id === 'launcher'}{#await import('./SessionLauncher.svelte') then m}<m.default project={top.props.project as { path: string; name: string }} />{/await}
    {:else if top.id === 'analysis'}{#await import('../analysis/AnalysisLauncher.svelte') then m}<m.default project={top.props.project as { path: string; name: string } | undefined} />{/await}
    {:else if top.id === 'promptgen'}{#await import('../promptgen/PromptGenerator.svelte') then m}<m.default />{/await}
    {:else if top.id === 'rename'}{#await import('./RenameDialog.svelte') then m}<m.default session={top.props.session as string} />{/await}
    {:else if top.id === 'close'}{#await import('./CloseDialog.svelte') then m}<m.default session={top.props.session as string} />{/await}
    {:else if top.id === 'quit'}{#await import('./QuitDialog.svelte') then m}<m.default />{/await}
    {:else if top.id === 'macro-preview'}{#await import('../macros/MacroPreview.svelte') then m}<m.default id={top.props.id as string} />{/await}
    {:else if top.id === 'macro-confirm'}{#await import('../macros/MacroConfirm.svelte') then m}<m.default />{/await}
    {:else if top.id === 'macro-editor'}{#await import('../macros/MacroEditor.svelte') then m}<m.default />{/await}
    {/if}
  {/key}
{/if}
