<script lang="ts">
  import RocketLaunch from 'phosphor-svelte/lib/RocketLaunch';
  import X from 'phosphor-svelte/lib/X';
  import { untrack } from 'svelte';
  import { chat, connection, prefs, rt, sessions } from '../../lib/stores/index.ts';
  import { advanceShip, shipPrompt } from './ship.ts';
  import { shipRuns } from './ship-runs.svelte.ts';

  let { session, busy }: { session: string; busy: boolean } = $props();
  let shown = $state<string | null>(null);
  const run = $derived(shipRuns.of(session));
  const pending = $derived(!!run && ['preparing', 'checking', 'deploying'].includes(run.phase));
  const unavailable = $derived(!connection.online || busy || !chat.has(session) || ['starting', 'ended', 'waiting'].includes(sessions.active?.status ?? 'ended'));
  const inWorld = $derived(prefs.interfaceMode === 'world');
  const labels = {
    preparing: 'Preparando el lanzamiento', checking: 'Comprobando el despliegue',
    deploying: 'Motores encendidos', success: '¡Despliegue confirmado!',
    failure: 'No pudo despegar', unconfirmed: 'Falta confirmar el despliegue',
  };

  $effect(() => {
    const id = session;
    const slice = chat.slice(id);
    const active = busy || slice.streaming.length > 0;
    const online = connection.online;
    const status = sessions.active?.status;
    untrack(() => {
      const current = shipRuns.of(id);
      if (!current || !online) return;
      if (['preparing', 'checking', 'deploying'].includes(current.phase) && (status === 'interrupted' || status === 'ended')) {
        shipRuns.set(id, { ...current, phase: 'failure', detail: 'El lanzamiento se interrumpió. Revisa la conversación antes de reintentar.' });
        return;
      }
      shipRuns.set(id, advanceShip(current, slice.entries, active || status === 'waiting'));
    });
  });

  /**
   * Inicia un encargo independiente del borrador y sus adjuntos en la sesión capturada.
   * No recibe parámetros; resuelve sin valor y convierte rechazos de transporte en un fallo visible.
   */
  async function launch(): Promise<void> {
    if (pending || unavailable) return;
    const target = session;
    const id = crypto.randomUUID();
    const entries = chat.slice(target).entries;
    shipRuns.set(target, { id, after: entries.at(-1)?.sequence ?? 0, phase: 'preparing', detail: 'El agente preparará y verificará el despliegue del proyecto.', started: false });
    shown = target;
    try {
      const ok = await rt().actions.run({ type: 'send', data: { session: target, text: shipPrompt(id), attachments: [] } });
      if (!ok) {
        const current = shipRuns.of(target);
        if (current) shipRuns.set(target, { ...current, phase: 'failure', detail: 'No se pudo enviar el encargo. Comprueba la conexión y vuelve a intentarlo.' });
      }
    } catch {
      const current = shipRuns.of(target);
      if (current) shipRuns.set(target, { ...current, phase: 'failure', detail: 'Se perdió la conexión al enviar el encargo. Revisa la conversación antes de reintentar.' });
    }
  }
</script>

<div class="ship" data-role="ship">
  <button class="btn" type="button" disabled={unavailable && !run} aria-expanded={shown === session} title="Pedir al agente que despliegue este proyecto" onclick={() => run ? shown = shown === session ? null : session : void launch()}>
    <RocketLaunch size={16} aria-hidden="true" />{pending ? 'Lanzamiento en curso' : 'Ship it'}
  </button>
  {#if run && shown === session}
    <section class="ship__panel" aria-label="Lanzamiento del despliegue" data-phase={run.phase} data-offline={!connection.online} data-world={inWorld}>
      <div class="ship__heading">
        <strong role="status">{!connection.online && pending ? 'Esperando conexión' : labels[run.phase]}</strong>
        <button class="btn btn--icon" type="button" aria-label="Ocultar lanzamiento" onclick={() => shown = null}><X size={15} aria-hidden="true" /></button>
      </div>
      {#if !inWorld}
        <div class="ship__scene" aria-hidden="true">
          <svg viewBox="0 0 320 160" fill="none">
            <path class="ship__ground" d="M32 143H288 M112 147H208" />
            <g class="ship__smoke">
              <ellipse cx="140" cy="139" rx="19" ry="6" /><ellipse cx="180" cy="139" rx="19" ry="6" />
            </g>
            <g class="ship__rocket">
              <path class="ship__flame" d="M151 112Q147 128 160 139Q173 128 169 112Z" />
              <g class="ship__fin ship__fin--left"><path d="M147 82L132 105V118L148 110Z" /></g>
              <g class="ship__fin ship__fin--right"><path d="M173 82L188 105V118L172 110Z" /></g>
              <g class="ship__body"><path d="M160 40C145 55 143 83 149 111H171C177 83 175 55 160 40Z" /><circle cx="160" cy="77" r="7" /><path d="M148 98H172" /></g>
              <g class="ship__nose"><path d="M160 40Q150 50 147 64H173Q170 50 160 40Z" /></g>
            </g>
            <g class="ship__burst"><path d="M160 81V61M179 90L195 77M182 112L204 118M161 121V143M140 113L120 126M138 91L120 79" /><circle cx="160" cy="102" r="21" /></g>
          </svg>
        </div>
      {:else}
        <p class="ship__foot">El cohete sale de la torre en el mundo 3D.</p>
      {/if}
      <p class="ship__detail">{run.detail}</p>
      {#if pending}
        <p class="ship__foot">{!connection.online ? 'El seguimiento continuará al reconectar.' : 'El cohete despegará al confirmar el resultado.'}</p>
      {:else}
        <button class="btn" type="button" disabled={unavailable} onclick={() => void launch()}>{run.phase === 'success' ? 'Nuevo lanzamiento' : 'Reintentar'}</button>
      {/if}
    </section>
  {/if}
</div>

<style>
  @layer components {
    .ship { position: relative; }
    .ship__panel { position: absolute; bottom: calc(100% + var(--space-3)); right: 0; z-index: var(--z-popover); width: min(340px, calc(100vw - 64px)); padding: var(--space-3); background: var(--popover-bg, var(--surface-2)); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); color: var(--fg); }
    .ship__heading { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); font-size: var(--fs-2); }
    .ship__scene { height: 150px; overflow: hidden; }
    svg { width: 100%; height: 100%; }
    .ship__ground { stroke: var(--fg-muted); stroke-width: 2; }
    .ship__rocket { transform-origin: 160px 112px; }
    .ship__body { fill: var(--surface-2); stroke: var(--fg); stroke-width: 2; }
    .ship__body circle { fill: var(--accent); }
    .ship__nose, .ship__fin { fill: var(--accent); stroke: var(--fg); stroke-width: 2; }
    .ship__flame { fill: var(--warn); opacity: 0; transform-origin: 160px 112px; }
    .ship__smoke { fill: var(--fg-muted); opacity: 0; transform-origin: 160px 140px; }
    .ship__burst { stroke: var(--warn); stroke-width: 3; opacity: 0; transform-origin: 160px 102px; }
    .ship__detail { margin: var(--space-2) 0; font-size: var(--fs-2); overflow-wrap: anywhere; max-height: 5em; overflow-y: auto; }
    .ship__foot { color: var(--fg-muted); font-size: var(--fs-1); }
    [data-phase='checking'] .ship__rocket, [data-phase='deploying'] .ship__rocket { animation: ship-rumble .16s linear infinite alternate; }
    [data-phase='checking'] .ship__flame, [data-phase='deploying'] .ship__flame { opacity: 1; animation: ship-fire .3s ease-in-out infinite alternate; }
    [data-phase='checking'] .ship__smoke, [data-phase='deploying'] .ship__smoke { animation: ship-smoke 1.6s ease-out infinite; }
    [data-phase='deploying'] .ship__flame { animation-duration: .12s; }
    [data-phase='success'] .ship__rocket { transform: translateY(-190px); animation: ship-lift 1.5s cubic-bezier(.7, 0, 1, .5) both; }
    [data-phase='success'] .ship__flame { opacity: 1; }
    [data-phase='success'] .ship__smoke { animation: ship-smoke 1.8s ease-out both; }
    [data-phase='failure'] .ship__burst { animation: ship-burst .6s ease-out both; }
    [data-phase='failure'] .ship__body { transform: translate(12px, 26px) rotate(22deg); transform-origin: 160px 112px; transition: transform .8s ease-out; }
    [data-phase='failure'] .ship__nose { transform: translate(-45px, 70px) rotate(-65deg); transform-origin: 160px 52px; transition: transform .9s ease-out; }
    [data-phase='failure'] .ship__fin--left { transform: translate(-42px, 24px) rotate(-40deg); transform-origin: 140px 110px; transition: transform .7s ease-out; }
    [data-phase='failure'] .ship__fin--right { transform: translate(50px, 20px) rotate(60deg); transform-origin: 180px 110px; transition: transform .9s ease-out; }
    [data-offline='true'] .ship__rocket, [data-offline='true'] .ship__smoke, [data-offline='true'] .ship__flame { animation-play-state: paused; }
    :global(:root[data-motion='none']) .ship__panel *, :global(:root[data-motion='subtle']) .ship__panel * { animation: none !important; transition: none !important; }
    @media (prefers-reduced-motion: reduce) { .ship__panel * { animation: none !important; transition: none !important; } }
    @keyframes ship-rumble { from { transform: translateX(-.6px); } to { transform: translateX(.6px); } }
    @keyframes ship-fire { from { transform: scaleY(.7); } to { transform: scaleY(1.1); } }
    @keyframes ship-smoke { from { opacity: .5; transform: scaleX(.5); } to { opacity: 0; transform: scaleX(2); } }
    @keyframes ship-lift { 0% { transform: translateY(0); } 25% { transform: translateY(-8px); } 100% { transform: translateY(-190px); } }
    @keyframes ship-burst { 0% { opacity: 0; transform: scale(.2); } 20% { opacity: 1; } 100% { opacity: 0; transform: scale(2); } }
  }
</style>
