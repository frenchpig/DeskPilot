<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import CommandPalette from './features/palette/CommandPalette.svelte';
  import ConnectionBanner from './features/shell/ConnectionBanner.svelte';
  import DialogHost from './features/shell/DialogHost.svelte';
  import { guardKeyboard } from './features/shell/keyboard-guard.ts';
  import { allViews, findView } from './features/shell/registry.ts';
  import StatusBar from './features/shell/StatusBar.svelte';
  import Tabs from './features/shell/Tabs.svelte';
  import Tree from './features/shell/Tree.svelte';
  import ViewHost from './features/shell/ViewHost.svelte';
  import { startKeyboard } from './lib/stores/keyboard.ts';
  import NoticeHost from './features/shell/NoticeHost.svelte';
  import { flashTaskbar, newlyWaiting, notifyWaiting, titleFor, waitingSessions } from './lib/attention.ts';
  import { sound } from './lib/sound/engine.ts';
  import { chat, connection, palette, prefs, rt, sessions, settings, unseen } from './lib/stores/index.ts';

  /** Por debajo de este ancho el panel lateral parte oculto (el CSS reduce además las columnas). */
  const NARROW_PX = 1099;

  const views = allViews();
  /** La vista vigente; un id desconocido cae en la primera registrada. */
  const current = $derived(findView(settings.view, views) ?? views[0]);
  const ready = $derived(connection.online && (sessions.activeId === null ? sessions.list.length === 0 : chat.has(sessions.activeId)));
  const showSide = $derived(settings.sideShown && (current.side !== undefined || current.sideLoad !== undefined));
  /** Sesiones que esperan a la persona: título de la ventana, aviso del sistema y destello de la barra de tareas. */
  const waiting = $derived(waitingSessions(sessions.list));
  const visibleId = $derived(settings.view === 'chat' ? sessions.activeId : null);
  let knownWaiting = new Set<string>();

  $effect(() => {
    document.title = titleFor(waiting.length, unseen.count);
  });

  $effect(() => {
    const list = sessions.list;
    const visible = visibleId;
    const enabled = prefs.sound;
    const reduced = prefs.reducedMotion;
    const notify = settings.notify;
    untrack(() => {
      sound.enabled = enabled;
      sound.reducedMotion = reduced;
      sound.notify = notify;
      for (const hit of unseen.observe(list, visible)) sound.play(hit.kind);
    });
  });

  $effect(() => {
    const now = waiting;
    untrack(() => {
      const fresh = newlyWaiting(knownWaiting, now);
      knownWaiting = new Set(now.map((s) => s.id));
      if (fresh.length === 0 || prefs.active) return;
      void notifyWaiting(fresh[0]);
      void flashTaskbar();
    });
  });

  /** La sesión visible manda: el núcleo la sigue y empuja sus cambios; la UI nunca pide snapshots por su cuenta. */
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

  onMount(() => {
    const stopKeyboard = startKeyboard(guardKeyboard(window));
    const query = matchMedia(`(max-width: ${NARROW_PX}px)`);
    const track = (): void => { settings.narrow = query.matches; };
    track();
    query.addEventListener('change', track);
    if (typeof AudioContext !== 'undefined') sound.bind(() => new AudioContext());
    const unlock = (): void => sound.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      stopKeyboard?.();
      query.removeEventListener('change', track);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  });
</script>

<svelte:window {onkeydown} />

<h1 class="sr-only">Agent Team</h1>
<div class="shell" data-side={showSide} data-tree={settings.treeOpen}>
  {#if settings.treeOpen}<Tree />{/if}
  <main class="center pane" data-view={current.id}>
    <Tabs />
    <ConnectionBanner />
    {#key current.id}<ViewHost component={current.component} load={current.load} title={current.title} />{/key}
  </main>
  {#if showSide}{#key current.id}<ViewHost component={current.side} load={current.sideLoad} title="el panel lateral" side />{/key}{/if}
  <StatusBar />
</div>
<CommandPalette />
<DialogHost />
<NoticeHost />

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
