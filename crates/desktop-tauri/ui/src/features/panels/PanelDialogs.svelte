<script lang="ts">
  import { sessions } from '../../lib/stores/index.ts';
  import Dialog from './Dialog.svelte';
  import { dialogs, feed } from './feed.svelte.ts';
  import SwarmHistory from './SwarmHistory.svelte';
  import WorktreesDialog from './WorktreesDialog.svelte';

  const entry = $derived(feed.entry(sessions.activeId));
</script>

<Dialog open={dialogs.swarm} title="Historial del swarm" onclose={() => (dialogs.swarm = false)}>
  {#if entry}<SwarmHistory data={entry.data} at={entry.at} />{:else}<p class="box__empty">Abre una sesión para ver sus subagentes.</p>{/if}
</Dialog>
<WorktreesDialog />
