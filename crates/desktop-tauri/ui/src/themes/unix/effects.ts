/**
 * Efecto de «unix»: el navegador de archivos FSN. Añade al panel lateral un visor con el árbol de proyectos y sesiones
 * como paisaje 3D (three.js, que solo se descarga aquí y solo si hace falta) o, sin WebGL, con movimiento reducido o por
 * elección, como plano isométrico SVG.
 *
 * Ciclo de vida (RAM: nada vivo con otra piel): `mount` crea el visor y todo lo que lo alimenta; la función que devuelve
 * y `dispose()` ejecutan la misma limpieza (rAF, observadores, escuchas, geometrías, materiales, renderer, contexto WebGL,
 * canvas y panel). El motor llama a la primera al montar otro efecto y a la segunda al dejar la piel.
 */
import type { EffectContext } from '../../lib/theme/types.ts';
import { activeVoice } from '../../lib/theme/detail.svelte.ts';
import { watchSwarm, type SwarmEntry } from '../../lib/theme/swarm-state.svelte.ts';
import { mountChrome } from './chrome.ts';
import { FLAT_H, FLAT_W, flatMarkup } from './flat.ts';
import { buildLayout, shorten } from './layout.ts';
import { readModel, signatureOf, type FsnModel } from './model.ts';
import type { Scene } from './scene.ts';
import { EMPTY_ASSIGNMENT, assignSlots, assignmentSignature, dotsOf, shownCount, type Assignment } from './swarm.ts';

/** Fotogramas del paisaje por segundo como máximo. */
const FPS = 30;
const FRAME_MS = 1000 / FPS;
/** Salto máximo de tiempo entre fotogramas (tras una pausa larga la cámara no debe saltar). */
const MAX_DT = 0.1;
/** Espera para agrupar cambios del DOM antes de releer el modelo. */
const SETTLE_MS = 120;
/** Relectura lenta por si cambia algo que ningún observador ve (p. ej. un texto renombrado). */
const POLL_MS = 2000;
/** Dónde engancha el panel: el aside lateral de la vista de chat. */
const HOST_SELECTOR = 'aside.side';
/**
 * Rejilla de la aplicación: el árbol, la columna central y el panel lateral son hijos directos suyos, así que basta
 * observar sus hijos (sin `subtree`) para ver aparecer o desaparecer el aside; los tokens del chat no la tocan.
 */
const SHELL_SELECTOR = '.shell';
const OBSERVED_ATTRS = ['data-s', 'aria-current', 'data-active', 'data-dim'];

/**
 * Caja del visor fijada con CSSOM (no la bloquea la CSP, a diferencia de un `<style>`): si effects.css no llega a
 * aplicarse, el visor conserva alto acotado y el canvas no empuja al contenedor (bucle ResizeObserver → setSize → alto).
 */
const VIEW_BOX: Record<string, string> = { position: 'relative', height: 'clamp(200px, 30vh, 300px)', overflow: 'hidden', contain: 'size layout paint' };
/** Capas que cubren el visor (SVG plano y etiquetas); el canvas las recibe en scene.ts. */
const LAYER_BOX: Record<string, string> = { position: 'absolute', inset: '0', width: '100%', height: '100%' };

type ViewKind = '3d' | 'flat';

/** Panel FSN ya montado en el DOM. */
interface Panel {
  el: HTMLElement;
  view: HTMLElement;
  flat: SVGSVGElement;
  sel: HTMLElement;
  meta: HTMLElement;
  tagline: HTMLElement;
  btn3d: HTMLButtonElement;
  btnFlat: HTMLButtonElement;
}

/** Una instancia viva del efecto; `teardown` es idempotente. */
interface Instance {
  teardown(): void;
}

let current: Instance | null = null;

/**
 * Comprueba si el navegador puede crear WebGL sin dejar el contexto de prueba vivo.
 *
 * @returns `true` si hay contexto WebGL disponible.
 */
export function webglAvailable(): boolean {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
  if (!gl) return false;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return true;
}

/**
 * Vista efectiva del visor.
 *
 * @param reduced `true` si el movimiento está apagado.
 * @param webglBroken `true` si no hay WebGL o se perdió el contexto.
 * @param userFlat `true` si el usuario eligió «Plano».
 * @returns `flat` cuando algo impide o desaconseja el 3D; `3d` en otro caso.
 */
export function effectiveView(reduced: boolean, webglBroken: boolean, userFlat: boolean): ViewKind {
  return reduced || webglBroken || userFlat ? 'flat' : '3d';
}

/**
 * Aplica propiedades de caja con CSSOM sobre un nodo.
 *
 * @param node elemento HTML o SVG.
 * @param props propiedad CSS → valor.
 */
function boxStyle(node: HTMLElement | SVGElement, props: Record<string, string>): void {
  for (const [name, value] of Object.entries(props)) node.style.setProperty(name, value);
}

/**
 * Crea el visor FSN (sin insertarlo en el documento).
 *
 * @returns las piezas del panel que el efecto actualiza.
 */
function createPanel(): Panel {
  const el = document.createElement('section');
  el.className = 'fsn';
  el.dataset.fsn = '';
  el.setAttribute('aria-label', 'Navegador de archivos 3D (fsn)');
  el.innerHTML = `
    <header class="fsn__bar"><span class="fsn__title">fsn</span>
      <div class="fsn__switch" role="group" aria-label="Tipo de vista">
        <button type="button" data-v="3d" aria-pressed="true">3D</button><button type="button" data-v="flat" aria-pressed="false">Plano</button>
      </div></header>
    <div class="fsn__view" role="img"><div class="fsn__labels" aria-hidden="true"></div>
      <svg class="fsn__flat" viewBox="0 0 ${FLAT_W} ${FLAT_H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg></div>
    <p class="fsn__info"><span class="fsn__sel"></span><span class="fsn__meta num"></span></p>
    <p class="fsn__tagline"></p>`;
  const q = <T extends Element>(s: string): T => el.querySelector(s) as T;
  const view = q<HTMLElement>('.fsn__view');
  const flat = q<SVGSVGElement>('.fsn__flat');
  boxStyle(view, VIEW_BOX);
  boxStyle(flat, LAYER_BOX);
  boxStyle(q<HTMLElement>('.fsn__labels'), LAYER_BOX);
  return {
    el,
    view,
    flat,
    sel: q('.fsn__sel'),
    meta: q('.fsn__meta'),
    tagline: q('.fsn__tagline'),
    btn3d: q('[data-v="3d"]'),
    btnFlat: q('[data-v="flat"]'),
  };
}

/**
 * Monta el efecto.
 *
 * @param ctx contexto del motor de temas (movimiento, foco y suscripción a cambios).
 * @returns limpieza que libera todo lo montado.
 */
export function mount(ctx: EffectContext): () => void {
  current?.teardown();
  const inst = createInstance(ctx);
  current = inst;
  return () => inst.teardown();
}

/** Libera todo lo que el módulo guarde (el motor lo llama al dejar la piel, tras la limpieza de `mount`). */
export function dispose(): void {
  current?.teardown();
  current = null;
}

/**
 * Crea y arranca una instancia del efecto.
 *
 * @param ctx contexto del motor de temas.
 * @returns la instancia, con su `teardown`.
 */
function createInstance(ctx: EffectContext): Instance {
  let alive = true;
  let panel: Panel | null = null;
  let model: FsnModel = { sessions: [], mood: 'idle', subs: 0 };
  let modelSig = '';
  /** Subagentes de la sesión visible (de los paneles) y su reparto en casillas del paisaje. */
  let entries: readonly SwarmEntry[] = [];
  let assignment: Assignment = EMPTY_ASSIGNMENT;
  let swarmSig = '';
  let scene: Scene | null = null;
  let sceneResize: ResizeObserver | null = null;
  let sceneTicket = 0;
  let webglBroken = false;
  let userFlat = false;
  let inView = true;
  let rafId = 0;
  let last = 0;
  let clock = 0;
  let settleTimer = 0;
  let pollTimer = 0;
  const observers: { disconnect(): void }[] = [];
  const watched = new Set<Element>();

  const reduced = (): boolean => ctx.motion() === 'none';
  const view = (): ViewKind => effectiveView(reduced(), webglBroken, userFlat);
  const animating = (): boolean => alive && !!scene && view() === '3d' && !document.hidden && ctx.active() && inView;

  /** Elimina el paisaje 3D (renderer, texturas, canvas, contexto) y cancela cargas en curso. */
  function destroyScene(): void {
    sceneTicket += 1;
    sceneResize?.disconnect();
    sceneResize = null;
    scene?.dispose();
    scene = null;
  }

  /** Carga three.js y crea el paisaje; si algo falla, cae al plano. */
  async function ensureScene(): Promise<void> {
    if (scene || webglBroken || !panel) return;
    const ticket = ++sceneTicket;
    if (!webglAvailable()) {
      webglBroken = true;
      syncView();
      return;
    }
    try {
      const [THREE, mod] = await Promise.all([import('three'), import('./scene.ts')]);
      if (!alive || ticket !== sceneTicket || !panel || view() !== '3d') return;
      scene = mod.createScene(THREE, panel.view, {
        onLost: () => {
          webglBroken = true;
          destroyScene();
          syncView();
        },
      });
      scene.setModel(model.sessions);
      scene.setMood(model.mood);
      scene.setSwarm(assignment);
      sceneResize = new ResizeObserver(() => scene?.resize());
      sceneResize.observe(panel.view);
      kick();
    } catch {
      if (!alive || ticket !== sceneTicket) return;
      destroyScene();
      webglBroken = true;
      syncView();
    }
  }

  /** Textos del panel que dependen del modelo (ruta, estado, accesibilidad y la frase de la voz). */
  function renderInfo(): void {
    if (!panel) return;
    const voice = activeVoice();
    const active = model.sessions.find((s) => s.active);
    const moodText = voice.moodLabels?.[model.mood as keyof typeof voice.moodLabels] ?? model.mood;
    const subsText = model.subs > 0 ? `${model.subs} ${model.subs === 1 ? 'subagente' : 'subagentes'}` : 'sin subagentes';
    panel.sel.textContent = active ? `/${active.project}/${shorten(active.label, 24)}` : '/';
    panel.meta.textContent = `${model.mood} · ×${model.subs}`;
    panel.tagline.textContent = voice.ticker?.[model.mood as keyof typeof voice.ticker] ?? '';
    panel.view.setAttribute('aria-label', `Árbol de ${model.sessions.length} sesiones; activa: ${active?.label ?? 'ninguna'}, ${moodText}, ${subsText}.`);
  }

  function renderFlat(): void {
    if (!panel) return;
    panel.flat.innerHTML = model.sessions.length ? flatMarkup(buildLayout(model.sessions), model.mood, assignment) : '';
  }

  /**
   * Reparte los subagentes en casillas (conservando las que ya tenían) y lo comunica al paisaje y al plano.
   *
   * @param repaint `true` para redibujar el plano si cambió el reparto (el llamador que ya lo hace pasa `false`).
   */
  function applySwarm(repaint: boolean): void {
    const next = assignSlots(assignment.map, dotsOf(entries, model.mood, model.subs));
    const sig = assignmentSignature(next);
    if (sig === swarmSig) return;
    swarmSig = sig;
    assignment = next;
    scene?.setSwarm(next);
    publishCounts();
    if (repaint && view() === 'flat') renderFlat();
  }

  /** Deja en el visor cuántos bloques de subagente hay (`data-agents`) y cuántos van al agregado «+N». */
  function publishCounts(): void {
    if (!panel) return;
    panel.view.dataset.agents = String(shownCount(assignment));
    panel.view.dataset.agentsMore = String(assignment.overflow);
  }

  /** Alinea panel, botones y renderer con la vista efectiva. */
  function syncView(): void {
    if (!panel) return;
    const v = view();
    panel.el.dataset.view = v;
    panel.el.dataset.why = reduced() ? 'reduced' : webglBroken ? 'no-webgl' : userFlat ? 'user' : '';
    panel.btn3d.setAttribute('aria-pressed', String(v === '3d'));
    panel.btnFlat.setAttribute('aria-pressed', String(v === 'flat'));
    panel.btn3d.disabled = reduced() || webglBroken;
    panel.btn3d.title = reduced() ? 'Movimiento reducido: vista plana' : webglBroken ? 'WebGL no disponible' : '';
    if (v === 'flat') {
      destroyScene();
      renderFlat();
    } else {
      void ensureScene();
    }
    kick();
  }

  /** Relee el modelo y repinta solo si cambió algo que se dibuja. */
  function refresh(force = false): void {
    if (!alive) return;
    attachPanel();
    watchTree();
    const next = readModel(document);
    const sig = signatureOf(next);
    if (!force && sig === modelSig) return;
    modelSig = sig;
    model = next;
    renderInfo();
    scene?.setModel(model.sessions);
    scene?.setMood(model.mood);
    applySwarm(false);
    if (view() === 'flat') renderFlat();
    kick();
  }

  /** Engancha el panel como primer hijo del aside lateral si existe y aún no está en él. */
  function attachPanel(): void {
    const host = document.querySelector(HOST_SELECTOR);
    if (!host) {
      if (panel?.el.isConnected) detachPanel();
      return;
    }
    if (!panel) {
      panel = createPanel();
      bindPanel(panel);
    }
    for (const stale of document.querySelectorAll('.fsn[data-fsn]')) if (stale !== panel.el) stale.remove();
    if (panel.el.parentElement !== host) {
      host.prepend(panel.el);
      watchTree();
      renderInfo();
      publishCounts();
      syncView();
    }
  }

  /** Saca el panel del documento cuando la vista lateral desaparece; el paisaje se libera con él. */
  function detachPanel(): void {
    destroyScene();
    panel?.el.remove();
  }

  function bindPanel(p: Panel): void {
    p.el.querySelector('.fsn__switch')?.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('button[data-v]');
      if (!b || b.disabled) return;
      userFlat = b.dataset.v === 'flat';
      syncView();
    });
    const io = new IntersectionObserver((seen) => {
      inView = seen[seen.length - 1]?.isIntersecting ?? true;
      if (inView) kick();
      else stopLoop();
    });
    io.observe(p.view);
    observers.push(io);
  }

  /** Observa el árbol de sesiones y las pestañas (cada vez que la interfaz los vuelva a crear). */
  function watchTree(): void {
    for (const el of document.querySelectorAll('.tree__scroll, .tabs')) {
      if (watched.has(el)) continue;
      watched.add(el);
      const mo = new MutationObserver(scheduleRefresh);
      mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: OBSERVED_ATTRS });
      observers.push(mo);
    }
  }

  function scheduleRefresh(): void {
    if (settleTimer || !alive) return;
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      refresh();
    }, SETTLE_MS);
  }

  /** Arranca el bucle si procede; si no, dibuja un único fotograma para que el canvas refleje el último cambio. */
  function kick(): void {
    if (!alive || rafId) return;
    if (animating()) {
      last = performance.now();
      rafId = requestAnimationFrame(loop);
    } else if (scene && !document.hidden && view() === '3d') {
      rafId = requestAnimationFrame((now) => {
        rafId = 0;
        draw(now);
      });
    }
  }

  function stopLoop(): void {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function draw(now: number): void {
    const dt = Math.min(MAX_DT, Math.max(0.001, (now - last) / 1000));
    last = now;
    clock += dt;
    if (inView) scene?.frame(dt, clock);
  }

  function loop(now: number): void {
    if (!animating()) {
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(loop);
    if (now - last >= FRAME_MS) draw(now);
  }

  /** Cambia de movimiento, foco o visibilidad: reajusta vista y bucle. */
  function onEnvironment(): void {
    if (!alive) return;
    syncView();
    if (!animating()) stopLoop();
  }

  const rootObserver = new MutationObserver(scheduleRefresh);
  rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mood', 'data-subagents'] });
  const shellObserver = new MutationObserver(scheduleRefresh);
  const shell = document.querySelector(SHELL_SELECTOR);
  if (shell) shellObserver.observe(shell, { childList: true });
  else shellObserver.observe(document.body, { childList: true, subtree: true });
  observers.push(rootObserver, shellObserver);
  const stopSwarm = watchSwarm((list) => {
    entries = list;
    applySwarm(true);
    kick();
  });
  const unsubscribe = ctx.subscribe(onEnvironment);
  document.addEventListener('visibilitychange', onEnvironment);
  window.addEventListener('pagehide', teardown);
  pollTimer = window.setInterval(() => {
    if (!document.hidden) refresh();
  }, POLL_MS);
  const unchrome = mountChrome(ctx);
  refresh(true);

  /** Limpieza completa e idempotente. */
  function teardown(): void {
    if (!alive) return;
    alive = false;
    stopLoop();
    window.clearTimeout(settleTimer);
    window.clearInterval(pollTimer);
    stopSwarm();
    unchrome();
    unsubscribe();
    document.removeEventListener('visibilitychange', onEnvironment);
    window.removeEventListener('pagehide', teardown);
    observers.forEach((o) => o.disconnect());
    observers.length = 0;
    watched.clear();
    detachPanel();
    panel = null;
    if (current && current.teardown === teardown) current = null;
  }

  return { teardown };
}
