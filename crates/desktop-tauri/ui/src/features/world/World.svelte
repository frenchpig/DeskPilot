<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import ArrowsOutCardinal from 'phosphor-svelte/lib/ArrowsOutCardinal';
  import Cube from 'phosphor-svelte/lib/Cube';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Rows from 'phosphor-svelte/lib/Rows';
  import Terminal from 'phosphor-svelte/lib/Terminal';
  import X from 'phosphor-svelte/lib/X';
  import { entriesOf } from '../../lib/theme/swarm-state.svelte.ts';
  import { panels, palette, prefs, sessions, settings, unseen } from '../../lib/stores/index.ts';
  import ActivityPill from '../chat/ActivityPill.svelte';
  import { liveActivity } from '../chat/live-activity.ts';
  import { shipRuns } from '../chat/ship-runs.svelte.ts';
  import { swarmFocus } from '../chat/swarm-focus.svelte.ts';
  import { feed } from '../panels/feed.svelte.ts';
  import { agentKey } from '../panels/model.ts';
  import SwarmAgent from '../panels/SwarmAgent.svelte';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { liveLabel } from '../shell/live-label.ts';
  import { sessionPhase, sessionPending } from '../shell/phase.ts';
  import { allViews, navigate } from '../shell/registry.ts';
  import type { FsnSession } from '../../themes/unix/layout.ts';
  import type { Scene } from '../../themes/unix/scene.ts';
  import type { WorldPalette } from '../../themes/unix/world-palette.ts';
  import { assignSlots, dotsOf, EMPTY_ASSIGNMENT, type Assignment } from '../../themes/unix/swarm.ts';
  import './world.css';
  import '../../themes/crt/world.css';
  import '../../themes/tui/world.css';
  import '../../themes/aero/world.css';
  import '../../themes/manivela/world.css';
  import '../../themes/llama/world.css';
  import '../../themes/turbo/world.css';
  import '../../themes/consejo/world.css';
  import './world-kit.css';
  import '../../themes/bitacora/world.css';
  import '../../themes/expediente/world.css';
  import '../../themes/glass/world.css';
  import '../../themes/golpe/world.css';
  import '../../themes/goo/world.css';
  import '../../themes/guru/world.css';
  import '../../themes/pestana/world.css';
  import '../../themes/verbos/world.css';
  import { hasWorldKit, worldVocab } from './world-vocab.ts';

  const FRAME_MS = 1000 / 30;
  const MAX_DT = 0.1;
  /** Ancho mínimo del escenario (px) para el chat completo; por debajo el chat se apila y no hay franja lateral. */
  const FULL_LAYOUT_MIN = 900;
  const views = allViews().filter((view) => view.nav !== false);
  const PHASE_NAMES: Readonly<Record<string, string>> = {
    starting: 'Iniciando', busy: 'Trabajando', waiting: 'Esperando respuesta',
    idle: 'En pausa', ended: 'Terminada', interrupted: 'Interrumpida',
  };

  let host = $state.raw<HTMLDivElement | null>(null);
  let scene = $state.raw<Scene | null>(null);
  let failed = $state(false);
  let loading = $state(false);
  let selectedPath = $state('');
  let visible = $state(true);
  let mounted = $state(false);
  let resizeObserver: ResizeObserver | null = null;
  let raf = 0;
  let previous = 0;
  let elapsed = 0;
  let generation = 0;
  let assignment: Assignment = EMPTY_ASSIGNMENT;
  let assignmentSession: string | null = null;
  /** Piel con la que se montó la escena actual (`null` si no hay). */
  let sceneSkin: string | null = null;

  const vocab = $derived(worldVocab(prefs.skin));

  /** Solo proyectos con sesiones activas: el catálogo completo vive en «Gestionar proyectos». */
  const projectItems = $derived(sessions.projects.map((project) => ({ path: project.path, name: project.name })));
  /** Una ruta elegida cuyo proyecto ya no tiene sesiones activas cede a la sesión activa o al primero. */
  const projectPath = $derived([selectedPath, sessions.active?.cwd].find((path) => path && projectItems.some((item) => item.path === path)) ?? projectItems[0]?.path ?? '');
  const project = $derived(projectItems.find((item) => item.path === projectPath));
  const ownSessions = $derived(sessions.list.filter((session) => session.cwd === projectPath && session.status !== 'ended'));
  const active = $derived(ownSessions.find((session) => session.id === sessions.activeId) ?? null);
  const phase = $derived(active ? sessionPhase(active.id, active.status) : 'idle');
  const mood = $derived(phase === 'busy' || phase === 'starting' ? 'running' : phase === 'waiting' ? 'waiting' : phase === 'interrupted' ? 'error' : phase === 'ended' ? 'ok' : 'idle');
  const agents = $derived(feed.entry(active?.id ?? null)?.data.agents ?? []);
  /** Consejo dibuja la ciudad entera (todos los proyectos a la vez); el resto de pieles, solo el proyecto elegido. */
  const shownSessions = $derived(prefs.skin === 'consejo' ? sessions.list.filter((session) => session.status !== 'ended') : ownSessions);
  const model = $derived<FsnSession[]>(shownSessions.map((session) => ({
    id: session.id, project: session.project, label: session.label,
    status: sessionPhase(session.id, session.status), active: session.id === sessions.activeId,
    subs: session.active_agents,
  })));
  const chatVisible = $derived(prefs.worldChatOpen || settings.view !== 'chat');
  const sceneView = $derived(loading && !scene ? 'loading' : scene ? '3d' : 'flat');
  const activity = $derived(liveActivity(active?.id ?? null));
  const workingAgents = $derived(agents.filter((agent) => agent.done === null));
  /** Foco FSN: zoom de cámara a la torre intacta + panel de info. */
  let focused = $state(false);
  /** Anchos medidos del escenario y de la franja del mundo en chat completo (0 si no aplica). */
  let stageWidth = $state(0);
  let stripWidth = $state(0);
  /** Chat completo en uso: elegido, con el chat abierto y ventana ancha (en estrecha el chat va abajo). */
  const fullLayout = $derived(prefs.worldLayout === 'full' && chatVisible && stageWidth > FULL_LAYOUT_MIN);

  /** Abre una sesión: acerca la cámara a la torre y muestra el chat plano. */
  function selectSession(id: string): void {
    const target = sessions.list.find((session) => session.id === id);
    if (!target) return;
    selectedPath = target.cwd;
    sessions.open(id);
    focused = true;
    prefs.worldChatOpen = true;
    prefs.worldPanelOpen = false;
    scene?.setFocus(true);
    void navigate('chat');
  }

  /** Quita el foco de cámara y pliega el chat (vista general del proyecto). */
  function clearFocus(): void {
    focused = false;
    prefs.worldChatOpen = false;
    prefs.worldPanelOpen = false;
    scene?.setFocus(false);
  }

  /** Restaura el ángulo y la distancia de la cámara del mundo. */
  function resetCamera(): void {
    scene?.resetView();
  }

  /** Cambia al proyecto elegido; si tiene sesiones, abre la primera. */
  function selectProject(path: string): void {
    selectedPath = path;
    const first = sessions.list.find((session) => session.cwd === path && session.status !== 'ended');
    if (first) selectSession(first.id);
    else clearFocus();
  }

  /** Abre el lanzador con el proyecto visible; sin proyecto abre el catálogo. */
  function newSession(): void {
    if (project) dialogs.open('launcher', { project: { path: project.path, name: project.name } });
    else dialogs.open('projects');
  }

  /** Cancela el fotograma pendiente y reinicia el reloj para la siguiente activación. */
  function stopFrames(): void {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    previous = 0;
  }

  /** Dibuja con un solo bucle limitado a 30 FPS; las pausas largas no hacen saltar la simulación. */
  function frame(now: number): void {
    raf = 0;
    if (!scene || document.hidden || !prefs.active || prefs.effective === 'none') return;
    if (!previous || now - previous >= FRAME_MS) {
      const dt = previous ? Math.min((now - previous) / 1000, MAX_DT) : 0;
      previous = now;
      elapsed += dt;
      scene.frame(dt, elapsed);
    }
    raf = requestAnimationFrame(frame);
  }

  /** Activa o pausa el único bucle según visibilidad, foco y preferencia de movimiento. */
  function syncFrames(): void {
    if (scene && !document.hidden && prefs.active && prefs.effective !== 'none') {
      if (!raf) raf = requestAnimationFrame(frame);
    } else stopFrames();
  }

  /** Libera WebGL y evita que una importación atrasada remonte la escena. */
  function disposeScene(): void {
    generation += 1;
    stopFrames();
    resizeObserver?.disconnect();
    resizeObserver = null;
    scene?.dispose();
    scene = null;
    sceneSkin = null;
    loading = false;
  }

  /** Paleta 3D según la piel elegida. */
  async function paletteFor(skin: string): Promise<WorldPalette> {
    if (skin === 'crt') return (await import('../../themes/crt/world-palette.ts')).CRT_WORLD;
    if (skin === 'tui') return (await import('../../themes/tui/world-palette.ts')).TUI_WORLD;
    if (skin === 'aero') return (await import('../../themes/aero/world-palette.ts')).AERO_WORLD;
    if (skin === 'manivela') return (await import('../../themes/manivela/world-palette.ts')).MANIVELA_WORLD;
    if (skin === 'llama') return (await import('../../themes/llama/world-palette.ts')).LLAMA_WORLD;
    if (skin === 'consejo') return (await import('../../themes/consejo/world-palette.ts')).CONSEJO_WORLD;
    if (skin === 'turbo') return (await import('../../themes/turbo/world-palette.ts')).TURBO_WORLD;
    if (skin === 'bitacora') return (await import('../../themes/bitacora/world-palette.ts')).BITACORA_WORLD;
    if (skin === 'expediente') return (await import('../../themes/expediente/world-palette.ts')).EXPEDIENTE_WORLD;
    if (skin === 'glass') return (await import('../../themes/glass/world-palette.ts')).GLASS_WORLD;
    if (skin === 'golpe') return (await import('../../themes/golpe/world-palette.ts')).GOLPE_WORLD;
    if (skin === 'goo') return (await import('../../themes/goo/world-palette.ts')).GOO_WORLD;
    if (skin === 'guru') return (await import('../../themes/guru/world-palette.ts')).GURU_WORLD;
    if (skin === 'pestana') return (await import('../../themes/pestana/world-palette.ts')).PESTANA_WORLD;
    if (skin === 'verbos') return (await import('../../themes/verbos/world-palette.ts')).VERBOS_WORLD;
    return (await import('../../themes/unix/world-palette.ts')).UNIX_WORLD;
  }

  /** Carga Three y la escena solo mientras el modo Mundo tiene movimiento. */
  async function loadScene(): Promise<void> {
    if (!mounted || !host || scene || loading || failed) return;
    loading = true;
    const ticket = ++generation;
    const skin = prefs.skin;
    try {
      const [THREE, module, worldPalette] = await Promise.all([
        import('three'),
        import('../../themes/unix/scene.ts'),
        paletteFor(skin),
      ]);
      if (!mounted || ticket !== generation || prefs.effective === 'none' || prefs.reducedMotion) return;
      const created = module.createScene(THREE, host, {
        mode: 'world',
        palette: worldPalette,
        onSelectSession: selectSession,
        onClearFocus: clearFocus,
        onLost: () => { failed = true; disposeScene(); },
      });
      scene = created;
      sceneSkin = skin;
      created.setFocus(focused);
      resizeObserver = new ResizeObserver(() => created.resize());
      resizeObserver.observe(host);
      created.resize();
      created.frame(0, elapsed);
      syncFrames();
    } catch (error) {
      console.error('Mundo: no se pudo montar la escena', error);
      failed = true;
      disposeScene();
    } finally {
      if (ticket === generation) loading = false;
    }
  }

  $effect(() => {
    const path = sessions.active?.cwd;
    if (path) selectedPath = path;
  });

  /** Los subagentes salen del snapshot de paneles aunque no se monte el panel lateral. */
  $effect(() => {
    const id = sessions.activeId;
    const raw = panels.raw(id);
    if (id && raw) untrack(() => feed.set(id, raw));
  });

  /**
   * Monta la escena al activar Mundo; solo la recrea si cambió la piel.
   * Las escrituras van en microtask: un $effect que dispone/carga en el mismo
   * flush dispara `effect_update_depth_exceeded` y deja el mundo en loading.
   */
  $effect(() => {
    const skin = prefs.skin;
    const node = host;
    const enabled = mounted && !!node && prefs.effective !== 'none' && !prefs.reducedMotion;
    void Promise.resolve().then(() => {
      if (!enabled) {
        if (scene || loading) disposeScene();
        return;
      }
      if (scene && sceneSkin === skin) return;
      if (scene || loading) disposeScene();
      failed = false;
      void loadScene();
    });
  });

  $effect(() => {
    const current = scene;
    const open = focused;
    if (current) untrack(() => current.setFocus(open));
  });

  /** Chat completo: el mundo sigue detrás del chat y lo enfocado se dibuja centrado en la franja libre de la izquierda. */
  $effect(() => {
    const current = scene;
    const full = fullLayout && stageWidth > 0 && stripWidth > 0;
    const span = full ? stripWidth / stageWidth : 1;
    if (current) untrack(() => current.setFrame(full ? span / 2 : 0.5, span));
  });

  /** En chat completo la cámara se acerca sola a la sesión abierta: nunca se ve el chat con el mundo en vista general. */
  $effect(() => {
    if (fullLayout && active && !untrack(() => focused)) untrack(() => { focused = true; });
  });

  /** El subagente señalado en el chat brilla en la plaza y atrae la cámara. */
  $effect(() => {
    const current = scene;
    const key = swarmFocus.key;
    if (current) untrack(() => current.setHighlight(key));
  });

  /** Cohete 3D en la torre de la sesión con Ship it en curso. */
  $effect(() => {
    const current = scene;
    const id = active?.id ?? null;
    const runs = shipRuns.bySession;
    const phase = id ? runs[id]?.phase ?? null : null;
    if (!current) return;
    untrack(() => current.setShip(id && phase ? { sessionId: id, phase } : null));
  });

  $effect(() => {
    const current = scene;
    const sessionsModel = model;
    const currentMood = mood;
    const currentAgents = entriesOf(agents);
    const id = active?.id ?? null;
    if (!current) return;
    if (assignmentSession !== id) { assignment = EMPTY_ASSIGNMENT; assignmentSession = id; }
    assignment = assignSlots(assignment.map, dotsOf(currentAgents, currentMood, active?.active_agents ?? 0));
    current.setModel(sessionsModel);
    current.setMood(currentMood);
    current.setSwarm(assignment);
    current.frame(0, elapsed);
  });

  $effect(() => {
    const isActive = prefs.active;
    const motion = prefs.effective;
    const current = scene;
    if (current && isActive && motion !== 'none' && visible) untrack(syncFrames);
    else untrack(stopFrames);
  });

  onMount(() => {
    mounted = true;
    const onVisibility = (): void => { visible = !document.hidden; syncFrames(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', onVisibility);
      disposeScene();
    };
  });
</script>

<div class="world-host" data-view="mundo" style:display="contents">
<div class="world" data-role="world" data-view={sceneView} data-chat={chatVisible} data-layout={prefs.worldLayout} data-mood={mood} data-focused={focused} data-wkit={hasWorldKit(prefs.skin) ? '' : undefined}>
  <header class="world__header">
    <div class="world__brand"><Terminal size={17} weight="bold" aria-hidden="true" /><span>DESKPILOT</span><strong>{vocab.brand}</strong></div>
    <nav class="world__nav" aria-label="Vistas">
      {#each views as view (view.id)}
        <button type="button" aria-current={settings.view === view.id ? 'page' : undefined} onclick={() => { prefs.worldChatOpen = true; void navigate(view.id); }}>{view.title}</button>
      {/each}
    </nav>
    <div class="world__header-actions">
      <button type="button" onclick={() => palette.toggle()} aria-label="Abrir comandos">Comandos</button>
      <button type="button" onclick={() => prefs.setInterfaceMode('classic')}>Modo ligero</button>
    </div>
  </header>

  <div class="world__project-bar">
    <label for="world-project">{vocab.project}</label>
    <select id="world-project" aria-label="Proyecto del mundo" value={projectPath} onchange={(event) => selectProject(event.currentTarget.value)}>
      {#if projectItems.length === 0}<option value="">Sin sesiones activas</option>{/if}
      {#each projectItems as item (item.path)}<option value={item.path}>{item.name}</option>{/each}
    </select>
    <span class="world__project-path" title={project?.path ?? ''}>{project?.path ?? 'Elige un proyecto para comenzar'}</span>
    <button type="button" aria-label="Proyectos" onclick={() => dialogs.open('projects')}>Gestionar proyectos</button>
    <button class="world__primary" type="button" aria-label="Nueva sesión" onclick={newSession}>+ Nueva sesión</button>
  </div>

  <div class="world__stage" data-role="stage" data-chat={chatVisible} bind:clientWidth={stageWidth}>
    <div class="world__strip" aria-hidden="true" bind:clientWidth={stripWidth}></div>
    <div class="world__scene" bind:this={host} data-world="true" aria-label="Mundo de sesiones de {project?.name ?? 'proyectos'}">
      <div class="fsn__labels"></div>
      {#if sceneView !== '3d'}
        <div class="world__flat" aria-live="polite">
          {#if sceneView === 'loading'}<p>Cargando el mundo…</p>
          {:else if ownSessions.length > 0}
            <p class="world__flat-title">{failed ? 'Vista sin 3D' : 'Vista estática'} · {project?.name}</p>
            <div class="world__flat-grid">
              {#each ownSessions as session (session.id)}
                <button type="button" class:active={session.id === sessions.activeId} onclick={() => selectSession(session.id)} aria-label="Abrir chat {session.label}">
                  <span class="world__flat-tower" data-status={sessionPhase(session.id, session.status)} aria-hidden="true"></span>
                  <span>{session.label}</span>
                  <small>{PHASE_NAMES[sessionPhase(session.id, session.status)] ?? session.status}</small>
                </button>
              {/each}
            </div>
          {:else}
            <p class="world__flat-title">{project ? 'Este proyecto aún no tiene conversaciones activas' : 'Elige un proyecto para comenzar'}</p>
            <button class="world__primary" type="button" onclick={newSession}>Crear conversación</button>
          {/if}
        </div>
      {/if}
    </div>
    <aside
      class="world__mission"
      data-role="world-panel"
      aria-live="polite"
      data-focused={focused && active !== null}
      data-open={focused}
    >
      <span class="world__session-caption">{focused ? vocab.focused : vocab.overview}</span>
      <strong>{active?.label ?? (project ? 'Sin sesión' : 'Sin proyecto')}</strong>
      <span class="world__phase" data-phase={phase}>{active ? (PHASE_NAMES[phase] ?? phase) : 'Elige o crea una conversación'}</span>
      {#if active && sessionPending(active.id, active.status) > 0}<span class="world__pending">Requiere tu atención</span>{/if}
      {#if focused && activity}
        <div class="world__activity-pill"><ActivityPill {activity} /></div>
      {/if}
      {#if focused && workingAgents.length > 0}
        <ul class="world__agent-list" aria-label="Qué hacen los subagentes">
          {#each workingAgents.slice(0, 5) as agent (agentKey(agent))}
            <li><SwarmAgent {agent} compact /></li>
          {/each}
        </ul>
        {#if workingAgents.length > 5}<span class="world__workers-more">+{workingAgents.length - 5} más</span>{/if}
      {:else if focused && agents.length > 0}
        <div class="world__workers" aria-label="Subagentes de la sesión">
          {#each agents.slice(0, 4) as agent (agentKey(agent))}
            <span title={agent.lastTool || agent.summary || agent.label} data-done={agent.done !== null}>{agent.label}</span>
          {/each}
          {#if agents.length > 4}<span>+{agents.length - 4}</span>{/if}
        </div>
      {:else if !focused}
        <p class="world__hint">Clic en una torre para acercarte y ver qué hace el agente.</p>
      {/if}
      {#if focused}
        <button class="world__unfocus" type="button" onclick={clearFocus}>Ver mundo</button>
      {/if}
    </aside>
    <div class="world__cam" data-slot="cam" role="group" aria-label="Cámara del mundo">
      <span class="world__cam-hint">Girar · zoom · clic vacío aleja</span>
      <button type="button" onclick={resetCamera} disabled={!scene} title="Restablecer ángulo">
        <ArrowsOutCardinal size={14} aria-hidden="true" /> Ángulo
      </button>
      {#if chatVisible}
        <span class="world__layout" role="group" aria-label="Disposición del chat">
          <button type="button" aria-pressed={prefs.worldLayout === 'full'} onclick={() => prefs.setWorldLayout('full')} title="Mundo enfocado a un lado y chat amplio">
            <Rows size={14} aria-hidden="true" /> Chat completo
          </button>
          <button type="button" aria-pressed={prefs.worldLayout === 'freecam'} onclick={() => prefs.setWorldLayout('freecam')} title="Mundo a pantalla completa y chat flotante">
            <Cube size={14} aria-hidden="true" /> Freecam
          </button>
        </span>
      {/if}
    </div>
    <button class="world__chat-toggle" type="button" aria-expanded={chatVisible} onclick={() => {
      if (chatVisible) clearFocus();
      else if (active) selectSession(active.id);
      else { void navigate('chat'); prefs.worldChatOpen = true; }
    }}>
      {chatVisible ? 'Cerrar conversación' : 'Abrir conversación'}
    </button>
  </div>

  <footer class="world__dock">
    <div class="world__dock-heading"><span>{vocab.sessions}</span><strong>{ownSessions.length}</strong></div>
    <div class="world__sessions" aria-label="Todos los chats del proyecto">
      {#each ownSessions as session (session.id)}
        <div class="world__session" data-active={session.id === sessions.activeId} data-phase={sessionPhase(session.id, session.status)}>
          <button class="world__session-open" data-role="tower" type="button" aria-label="Abrir chat {session.label}" aria-current={session.id === sessions.activeId && settings.view === 'chat' ? 'true' : undefined} onclick={() => selectSession(session.id)}>
            <span class="world__session-led" aria-hidden="true"></span><span class="world__session-label">{liveLabel(session.label, sessionPhase(session.id, session.status), unseen.has(session.id), session.silent_since != null)}</span>
            {#if sessionPending(session.id, session.status) > 0}<span class="world__session-pending" aria-label="requiere atención">!</span>{/if}
          </button>
          <button class="world__session-action" type="button" aria-label="Renombrar sesión {session.label}" title="Renombrar" onclick={() => dialogs.open('rename', { session: session.id })}><PencilSimple size={14} aria-hidden="true" /></button>
          <button class="world__session-action" type="button" aria-label="Cerrar sesión {session.label}" title="Cerrar" onclick={() => dialogs.open('close', { session: session.id })}><X size={14} aria-hidden="true" /></button>
        </div>
      {/each}
      {#if ownSessions.length === 0}<span class="world__dock-empty">Sin chats en este proyecto</span>{/if}
    </div>
  </footer>
</div>
</div>
