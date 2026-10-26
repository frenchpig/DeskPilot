<script lang="ts">
  import { flushSync, onMount } from 'svelte';
  import { app, type View } from './lib/app.svelte.ts';
  import ChatView from './features/chat/ChatView.svelte';
  import CommandPalette from './features/palette/CommandPalette.svelte';
  import SidePanel from './features/panels/SidePanel.svelte';
  import AppearanceView from './features/settings/AppearanceView.svelte';
  import UsageView from './features/settings/UsageView.svelte';
  import StatusBar from './features/shell/StatusBar.svelte';
  import Tabs from './features/shell/Tabs.svelte';
  import Tree from './features/shell/Tree.svelte';
  import { prefs } from './lib/theme/prefs.svelte.ts';

  /** Cambia de vista con View Transition; `flushSync` deja el DOM listo dentro del callback. */
  function setView(view: View): void {
    if (view === app.view) return;
    void prefs.switchView(() => flushSync(() => { app.view = view; }));
  }

  function onkeydown(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      app.paletteOpen = !app.paletteOpen;
    }
  }

  onMount(() => {
    document.documentElement.dataset.ready = 'true';
  });
</script>

<svelte:window {onkeydown} />

<h1 class="sr-only">Agent Team</h1>
<div class="shell" data-side={app.sideOpen && app.view === 'chat'}>
  <Tree onview={setView} onpalette={() => (app.paletteOpen = true)} />
  <main class="center pane">
    <Tabs />
    {#if app.view === 'chat'}
      <ChatView />
    {:else if app.view === 'usage'}
      <UsageView />
    {:else}
      <AppearanceView />
    {/if}
  </main>
  {#if app.sideOpen && app.view === 'chat'}<SidePanel />{/if}
  <StatusBar />
</div>
<CommandPalette />

<style>
  @layer components {
    .shell {
      display: grid; height: 100dvh; padding: var(--shell-pad, 0); gap: var(--gap);
      grid-template-columns: var(--tree-w) minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr) var(--status-h);
      grid-template-areas: 'tree center' 'status status';
    }
    .shell[data-side='true'] {
      grid-template-columns: var(--tree-w) minmax(0, 1fr) var(--side-w);
      grid-template-areas: 'tree center side' 'status status status';
    }
    .center { grid-area: center; margin-left: var(--collapse); overflow: hidden; }
    .shell :global(.side) { margin-left: var(--collapse); }
  }
</style>
