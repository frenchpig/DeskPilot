<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import ChatView from './features/chat/ChatView.svelte';
  import DocsView from './features/library/DocsView.svelte';
  import CommandPalette from './features/palette/CommandPalette.svelte';
  import SidePanel from './features/panels/SidePanel.svelte';
  import AppearanceView from './features/settings/AppearanceView.svelte';
  import SettingsView from './features/settings/SettingsView.svelte';
  import StartupView from './features/settings/StartupView.svelte';
  import UsageView from './features/settings/UsageView.svelte';
  import ConnectionBanner from './features/shell/ConnectionBanner.svelte';
  import StatusBar from './features/shell/StatusBar.svelte';
  import Tabs from './features/shell/Tabs.svelte';
  import Tree from './features/shell/Tree.svelte';
  import { startKeyboard } from './lib/stores/keyboard.ts';
  import { chat, connection, palette, rt, sessions, settings } from './lib/stores/index.ts';

  const ready = $derived(connection.online && sessions.activeId !== null && chat.has(sessions.activeId));
  const showSide = $derived(settings.sideOpen && settings.view === 'chat');

  /** La sesión visible manda: el núcleo empuja sus cambios y se pide su snapshot si falta. */
  $effect(() => {
    const id = sessions.activeId;
    untrack(() => void rt().sync.show(id));
  });

  $effect(() => {
    document.documentElement.dataset.ready = String(ready);
  });

  /** Ctrl+K abre la paleta; el resto de atajos los gestiona el keymap. */
  function onkeydown(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      palette.toggle();
    }
  }

  onMount(() => startKeyboard(window));
</script>

<svelte:window {onkeydown} />

<h1 class="sr-only">Agent Team</h1>
<div class="shell" data-side={showSide} data-tree={settings.treeOpen}>
  {#if settings.treeOpen}<Tree />{/if}
  <main class="center pane">
    <Tabs />
    <ConnectionBanner />
    {#if settings.view === 'chat'}
      <ChatView />
    {:else if settings.view === 'usage'}
      <UsageView />
    {:else if settings.view === 'docs'}
      <DocsView />
    {:else if (settings.view as string) === 'settings'}
      <SettingsView />
    {:else if (settings.view as string) === 'startup'}
      <StartupView />
    {:else}
      <AppearanceView />
    {/if}
  </main>
  {#if showSide}<SidePanel />{/if}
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
    .shell[data-tree='false'] { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'center' 'status'; }
    .shell[data-side='true'] {
      grid-template-columns: var(--tree-w) minmax(0, 1fr) var(--side-w);
      grid-template-areas: 'tree center side' 'status status status';
    }
    .shell[data-side='true'][data-tree='false'] {
      grid-template-columns: minmax(0, 1fr) var(--side-w);
      grid-template-areas: 'center side' 'status status';
    }
    .center { grid-area: center; margin-left: var(--collapse); overflow: hidden; }
    .shell :global(.side) { margin-left: var(--collapse); }
  }
</style>
