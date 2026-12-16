<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { startRelayFollow } from './features/chat/relay-follow.ts';
  import ConnectionBanner from './features/shell/ConnectionBanner.svelte';
  import { installCloseGuard } from './features/shell/close-guard.ts';
  import DialogHost from './features/shell/DialogHost.svelte';
  import { closesOnNavigate, DrawerFocus, isDrawerDismiss, visibleDrawer, type NavSnapshot } from './features/shell/drawers.ts';
  import { guardKeyboard } from './features/shell/keyboard-guard.ts';
  import { allViews, findView } from './features/shell/registry.ts';
  import Rail from './features/shell/Rail.svelte';
  import StatusBar from './features/shell/StatusBar.svelte';
  import Tabs from './features/shell/Tabs.svelte';
  import Tree from './features/shell/Tree.svelte';
  import ViewHost from './features/shell/ViewHost.svelte';
  import { startKeyboard } from './lib/stores/keyboard.ts';
  import NoticeHost from './features/shell/NoticeHost.svelte';
  import UpdateNotice from './features/updates/UpdateNotice.svelte';
  import { flashTaskbar, newlyWaiting, notifyWaiting, titleFor, waitingSessions, workingSessions } from './lib/attention.ts';
  import { startRootState } from './lib/theme/root-state.svelte.ts';
  import { chat, connection, palette, prefs, rt, sessions, settings, unseen } from './lib/stores/index.ts';
  import { sound } from './lib/sound/engine.ts';

  /** Por debajo de este ancho el árbol y el panel lateral pasan a ser cajones superpuestos. */
  const NARROW_PX = 1099;

  const views = allViews();
  /** La vista vigente; un id desconocido cae en la primera registrada. */
  const current = $derived(findView(settings.view, views) ?? views[0]);
  /** Lista para usar: con la sesión visible cargada o con su error persistente ya mostrado (no queda esperando para siempre). */
  const ready = $derived(connection.online && (sessions.activeId === null ? sessions.list.length === 0 : chat.has(sessions.activeId) || chat.errorOf(sessions.activeId) !== null || chat.syncError(sessions.activeId) !== null));
  const world = $derived(prefs.interfaceMode === 'world');
  const hasSide = $derived(current.side !== undefined || current.sideLoad !== undefined);
  /** Ventana estrecha fuera del modo Mundo: el árbol y el panel lateral son cajones en vez de columnas. */
  const drawers = $derived(!world && settings.narrow);
  /** Cajón que se pinta ahora (`''`, `tree` o `side`); se publica también como `data-drawer`. */
  const drawer = $derived(visibleDrawer(settings.drawer, drawers, hasSide));
  const treeShown = $derived(!world && settings.treeShown);
  const showSide = $derived((world ? prefs.worldPanelOpen : settings.sideShown) && hasSide);
  /** Preferencia del panel lateral (sin contar el cajón): lo que publican `data-side` y las pieles del revamp. */
  const sidePref = $derived((world ? prefs.worldPanelOpen : settings.sideOpen) && hasSide);
  const worldChatHidden = $derived(world && !prefs.worldChatOpen && current.id === 'chat');
  /** Sesiones que esperan a la persona: título de la ventana, aviso del sistema y destello de la barra de tareas. */
  const waiting = $derived(waitingSessions(sessions.list));
  const working = $derived(workingSessions(sessions.list));
  const visibleId = $derived(settings.view === 'chat' && !worldChatHidden ? sessions.activeId : null);
  let knownWaiting = new Set<string>();

  $effect(() => {
    document.title = titleFor(waiting.length, unseen.count, working.length);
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

  const drawerFocus = new DrawerFocus(document);
  let navSeen: NavSnapshot = { key: '', drawer: '' };

  /** El foco entra al cajón al abrirse y vuelve a su botón al cerrarse. */
  $effect(() => {
    const open = drawer;
    untrack(() => drawerFocus.sync(open));
  });

  /** Cambiar de vista o de sesión cierra el cajón (salvo que se haya abierto en esa misma pasada). */
  $effect(() => {
    const next: NavSnapshot = { key: `${settings.view}|${sessions.activeId ?? ''}`, drawer: settings.drawer };
    untrack(() => {
      if (closesOnNavigate(navSeen, next)) settings.closeDrawer();
      navSeen = next;
    });
  });

  /** Ctrl+K abre la paleta; Esc cierra el cajón abierto; el resto de atajos los gestiona el keymap. */
  function onkeydown(e: KeyboardEvent): void {
    if (drawer !== '' && isDrawerDismiss(e, document)) {
      e.preventDefault();
      settings.closeDrawer();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      palette.toggle();
    }
  }

  onMount(() => {
    const stopKeyboard = startKeyboard(guardKeyboard(window));
    const query = matchMedia(`(max-width: ${NARROW_PX}px)`);
    const track = (): void => settings.setNarrow(query.matches);
    track();
    query.addEventListener('change', track);
    if (typeof AudioContext !== 'undefined') sound.bind(() => new AudioContext());
    const unlock = (): void => sound.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    const stopRootState = startRootState(document.documentElement, () => ({ world, tree: !world && settings.treeOpen, side: sidePref, drawer }));
    const closeGuard = installCloseGuard();
    const stopRelayFollow = startRelayFollow({ sessions, palette, restart: (session) => rt().actions.run({ type: 'restart', data: { session } }) });
    return () => {
      stopRelayFollow();
      void closeGuard.then((stop) => stop());
      stopRootState();
      stopKeyboard?.();
      query.removeEventListener('change', track);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  });
</script>

<svelte:window {onkeydown} />

<h1 class="sr-only">DeskPilot</h1>
<a class="skip-link" href="#shell-main">Ir al contenido</a>
{#if world}
  {#await import('./features/world/World.svelte')}
    <div class="world-loading" role="status">Abriendo el mundo… <button class="btn" type="button" onclick={() => prefs.setInterfaceMode('classic')}>Modo ligero</button></div>
  {:then module}
    <module.default />
  {:catch}
    <div class="world-loading" role="alert">No se pudo abrir el mundo. <button class="btn" type="button" onclick={() => prefs.setInterfaceMode('classic')}>Volver al modo ligero</button></div>
  {/await}
{/if}
{#snippet treePane()}<Tree />{/snippet}
{#snippet sidePane()}{#key current.id}<ViewHost component={current.side} load={current.sideLoad} title="el panel lateral" side />{/key}{/snippet}
<div class="shell" data-side={showSide && !drawers} data-tree={treeShown && !drawers} data-world={world} data-layout={world ? prefs.worldLayout : undefined} data-chat-hidden={worldChatHidden} data-narrow={drawers} data-drawer={drawer} data-banner={connection.banner !== null}>
  <ConnectionBanner />
  {#if !world}<Rail />{/if}
  {#if drawer !== ''}<button class="scrim" type="button" tabindex="-1" aria-label="Cerrar el panel" data-role="scrim" onclick={() => settings.closeDrawer()}></button>{/if}
  {#if treeShown}
    {#if drawers}<div class="drawer" data-role="drawer" data-edge="start">{@render treePane()}</div>{:else}{@render treePane()}{/if}
  {/if}
  <main class="center pane" id="shell-main" tabindex="-1" aria-label={current.title} data-region="center" data-view={current.id} inert={worldChatHidden}>
    <Tabs />
    {#key current.id}<ViewHost component={current.component} load={current.load} title={current.title} />{/key}
  </main>
  {#if showSide}
    {#if drawers}<div class="drawer" data-role="drawer" data-edge="end">{@render sidePane()}</div>{:else}{@render sidePane()}{/if}
  {/if}
  {#if world && showSide}<button class="btn world-panel-close" type="button" onclick={() => prefs.worldPanelOpen = false}>Cerrar panel</button>{/if}
  <StatusBar />
</div>
{#if palette.open}
  {#await import('./features/palette/CommandPalette.svelte') then module}
    <module.default />
  {:catch}
    <div role="alert">No se pudo abrir la paleta. <button class="btn" type="button" onclick={() => (palette.open = false)}>Cerrar</button></div>
  {/await}
{/if}
<DialogHost />
<NoticeHost />
<UpdateNotice />

<style>
  @layer components {
    :global(:root) { --world-chat-width: clamp(380px, 42vw, 680px); --world-strip-w: clamp(300px, 28vw, 500px); }
    :global(:root) { --drawer-w: 320px; --z-drawer: 25; }
    /*
     * Rail de vistas · sesiones · centro · inspector, con la barra de estado debajo. Las columnas opcionales salen de la plantilla (no quedan a 0 px) para que `--gap` no deje huecos.
     * La fila del aviso de conexión (`conn`) solo existe mientras hay aviso: sin él, las variables `--conn-*` no están definidas y
     * `var(--conn-3,)` no aporta nada, así que la fila mide 0 y tampoco deja su hueco. En ventana estrecha el árbol y el panel
     * lateral no son columnas (`data-tree` / `data-side` quedan en `false`): son cajones sobre la celda central.
     */
    .shell {
      display: grid; height: 100dvh; padding: var(--shell-pad, 0); gap: var(--gap);
      grid-template-columns: var(--rail-w) var(--tree-w) minmax(0, 1fr);
      grid-template-rows: var(--conn-row,) minmax(0, 1fr) var(--status-h);
      grid-template-areas: var(--conn-3,) 'rail tree center' 'status status status';
    }
    .shell[data-banner='true'] { --conn-row: auto; --conn-2: 'conn conn'; --conn-3: 'conn conn conn'; --conn-4: 'conn conn conn conn'; }
    .shell[data-tree='false'] { grid-template-columns: var(--rail-w) minmax(0, 1fr); grid-template-areas: var(--conn-2,) 'rail center' 'status status'; }
    .shell[data-side='true'] {
      grid-template-columns: var(--rail-w) var(--tree-w) minmax(0, 1fr) var(--side-w);
      grid-template-areas: var(--conn-4,) 'rail tree center side' 'status status status status';
    }
    .shell[data-side='true'][data-tree='false'] {
      grid-template-columns: var(--rail-w) minmax(0, 1fr) var(--side-w);
      grid-template-areas: var(--conn-3,) 'rail center side' 'status status status';
    }
    /* Cajones (ventana estrecha): sobre la celda central, bajo el aviso y la tira de pestañas (así sus botones, también el que abre el panel lateral, siguen al alcance); el telón recoge el clic de fuera. Solo transform y opacity. */
    .drawer {
      grid-area: center; z-index: var(--z-drawer); display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr);
      min-width: 0; min-height: 0; width: min(var(--drawer-w), 100%); margin-top: var(--tabs-h);
      background: var(--bg); box-shadow: var(--elev-3, 0 12px 32px #0006);
      animation: drawer-in-start var(--dur-base) var(--ease-enter) both;
    }
    .drawer[data-edge='start'] { justify-self: start; }
    .drawer[data-edge='end'] { justify-self: end; animation-name: drawer-in-end; }
    .drawer > :global(.tree), .drawer > :global(.side) { grid-area: auto; margin: 0; }
    .drawer > :global([data-region]:focus) { outline: none; }
    .scrim {
      grid-area: center; z-index: calc(var(--z-drawer) - 1); margin: var(--tabs-h) 0 0; padding: 0; border: 0; cursor: default;
      background: color-mix(in srgb, var(--bg) 60%, transparent);
      animation: enter-fade var(--dur-base) var(--ease-enter) both;
    }
    @keyframes -global-drawer-in-start { from { opacity: 0; transform: translateX(-16px); } }
    @keyframes -global-drawer-in-end { from { opacity: 0; transform: translateX(16px); } }
    @media (prefers-reduced-motion: reduce) {
      .drawer, .scrim { animation: none; }
    }
    .shell[data-world='true'] :global([data-region='conn']) { position: absolute; inset: 0 0 auto; z-index: 3; pointer-events: auto; background: var(--surface-1); }
    .skip-link { position: fixed; top: var(--space-2); left: var(--space-2); z-index: var(--z-popover); padding: var(--space-2) var(--space-3); background: var(--surface-1); color: var(--fg); border: 1px solid var(--accent); border-radius: var(--btn-radius); transform: translateY(-200%); }
    .skip-link:focus-visible { transform: none; }
    .center:focus { outline: none; }
    .center { grid-area: center; margin-left: var(--collapse); overflow: hidden; }
    .shell :global(.side) { margin-left: var(--collapse); }
    .world-loading { position: fixed; inset: 0; z-index: 1; padding: 24px; background: #060b1c; color: #e8f0ff; }
    .shell[data-world='true'] { display: block; position: relative; z-index: 2; padding: 0; pointer-events: none; }
    .shell[data-world='true'] .center {
      position: absolute; inset: 110px 24px calc(var(--status-h) + 78px) auto; width: var(--world-chat-width); margin: 0;
      border: 1px solid var(--line-strong, var(--line)); border-radius: 6px; background: var(--surface-1);
      box-shadow: 0 12px 32px #0006; pointer-events: auto;
    }
    .shell[data-world='true'][data-chat-hidden='true'] .center {
      visibility: hidden; pointer-events: none; width: 0; min-width: 0; padding: 0; border: 0; overflow: hidden;
    }
    .shell[data-world='true'] :global(.sbar) { position: absolute; inset: auto 0 0; pointer-events: auto; background: var(--surface-1); }
    .shell[data-world='true'] :global(.side) {
      position: absolute; inset: 110px 24px calc(var(--status-h) + 78px) auto; width: min(360px, 32vw); margin: 0;
      background: var(--surface-1); box-shadow: 0 12px 32px #0006; pointer-events: auto;
    }
    .shell[data-world='true'][data-side='true'] .center { right: calc(min(360px, 32vw) + 36px); width: min(var(--world-chat-width), calc(68vw - 60px)); }
    .world-panel-close { position: absolute; top: 114px; right: 30px; z-index: 4; pointer-events: auto; }
    /* Chat completo: el chat se extiende desde la franja del mundo hasta el borde (o el panel lateral). */
    /* Es una ventana sobre el mundo, no un hueco: el mundo sigue detrás y el marco de acento la distingue del chat flotante. Cada skin le da su ventana. */
    .shell[data-world='true'][data-layout='full'] .center {
      left: calc(var(--world-strip-w) + 36px); width: auto;
      border: 2px solid var(--accent); border-radius: var(--pane-radius);
      background: color-mix(in srgb, var(--surface-1) 86%, transparent);
      backdrop-filter: blur(10px);
      box-shadow: var(--pane-shadow), var(--elev-3, 0 18px 48px #0009);
    }
    .shell[data-world='true'][data-layout='full'][data-side='true'] .center { width: auto; }
    @media (max-width: 900px) {
      .shell[data-world='true'][data-layout='full'] .center { left: 12px; }
    }
    @media (max-width: 899px) {
      .shell[data-world='true'] .center { inset: 45dvh 12px calc(var(--status-h) + 66px); width: auto; }
      .shell[data-world='true'][data-side='true'] .center { right: 12px; width: auto; }
      .shell[data-world='true'] :global(.side) { inset: 45dvh 12px calc(var(--status-h) + 66px); width: auto; z-index: 3; }
      .world-panel-close { top: calc(45dvh + 4px); right: 18px; }
    }
  }
</style>
