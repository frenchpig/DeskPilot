<script lang="ts">
  import CloseDialog from './CloseDialog.svelte';
  import { dialogs } from './dialogs.svelte.ts';
  import GithubImportDialog from './GithubImportDialog.svelte';
  import PathPickerDialog from './PathPickerDialog.svelte';
  import ProjectPicker from './ProjectPicker.svelte';
  import QuitDialog from './QuitDialog.svelte';
  import RenameDialog from './RenameDialog.svelte';
  import SessionLauncher from './SessionLauncher.svelte';

  const top = $derived(dialogs.current);
</script>

<!-- `#key` recrea el diálogo al cambiar de uno a otro dentro de un flujo (cada uno abre su propio <dialog> modal). -->
{#if top}
  {#key `${dialogs.stack.length}:${top.id}`}
    {#if top.id === 'projects'}<ProjectPicker />
    {:else if top.id === 'path'}<PathPickerDialog />
    {:else if top.id === 'github'}<GithubImportDialog />
    {:else if top.id === 'launcher'}<SessionLauncher project={top.props.project as { path: string; name: string }} />
    {:else if top.id === 'rename'}<RenameDialog session={top.props.session as string} />
    {:else if top.id === 'close'}<CloseDialog session={top.props.session as string} />
    {:else if top.id === 'quit'}<QuitDialog />
    {/if}
  {/key}
{/if}
