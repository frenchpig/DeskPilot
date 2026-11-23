<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import CaretUp from 'phosphor-svelte/lib/CaretUp';
  import { onDestroy, untrack } from 'svelte';
  import Markdown from '../../lib/md/Markdown.svelte';
  import { activeVoice } from '../../lib/theme/detail.svelte.ts';
  import { foldLines } from '../panels/calc.ts';
  import { dialogs } from '../panels/feed.svelte.ts';
  import { agentKey, type SwarmAgent } from '../panels/model.ts';
  import Mascot from '../shell/Mascot.svelte';
  import type { MascotPose } from '../shell/mascot.ts';
  import { agentsText } from './activity.ts';
  import { swarmDismissed, swarmFocus } from './swarm-focus.svelte.ts';
  import { agentInitials, elapsedText, recentTools, shortTitle, workingText } from './swarm-summary.ts';
  import { openNowPanel } from './view.svelte.ts';

  interface Props {
    /** Subagentes de la ronda que aún trabajan. */
    agents: SwarmAgent[];
    /** Subagentes que fallaron y la persona aún no quitó: quedan fijados arriba. */
    failed?: SwarmAgent[];
    /** Texto del turno del orquestador (stream o último Assistant); `''` si todavía no habló. */
    text: string;
    /** El turno sigue abierto. */
    busy: boolean;
    pose: MascotPose | null;
    /** Hay una acción pendiente (dock): el bloque se muestra plegado y sin poder desplegarse; el estado guardado no se toca. */
    locked?: boolean;
    /** La bandeja tiene el tablero desplegado (solo uno de sus paneles está abierto a la vez). */
    unfolded?: boolean;
    /** Pide a la bandeja desplegar o plegar el tablero. */
    onfold?: () => void;
  }
  let { agents, failed = [], text, busy, pose, locked = false, unfolded = false, onfold }: Props = $props();
  const uid = $props.id();
  const bodyId = `${uid}-body`;
  /** Fichas visibles en la línea plegada; el resto se resume en «+N». */
  const MAX_CHIPS = 12;
  /** Últimos pasos de cada tarjeta del tablero; los que no caben en su alto se recortan por arriba (los más viejos). */
  const TRACE_MAX = 6;
  /**
   * Alto (px) por debajo del cual una tarjeta es compacta: solo cabecera y paso actual. Se mide en JS porque un
   * `container: size` deja pendientes en Chrome las animaciones de sus descendientes (los pasos no llegaban a verse).
   */
  const CARD_COMPACT_PX = 134;
  let cardHeights = $state<Record<string, number>>({});

  /**
   * Una sola tarjeta para el orquestador y su swarm: es una línea (quién, cuántos, una ficha por subagente y la última
   * herramienta) cuyo clic abre «Ahora» en el panel lateral; el chevron despliega además lo que dijo el orquestador y
   * el tablero de subagentes, con los fallidos fijados arriba. Señalar una fila resalta su bloque en la plaza del Mundo.
   */
  const open = $derived(unfolded && !locked);
  const voice = $derived(activeVoice());
  const recent = $derived(recentTools(agents));
  const preview = $derived(foldLines(text, 3, 72).visible.join('\n'));
  const rows = $derived(keyedAgents([...failed, ...agents]));
  /** Subagente del ticker plegado: el último lanzado que sigue trabajando (o el primer fallido). */
  const lead = $derived(agents.at(-1) ?? failed[0]);
  const status = $derived(`${agentsText(agents.length)} en swarm${failed.length > 0 ? `, ${failed.length} con fallo` : ''}`);

  /**
   * Asigna a cada subagente una clave única para el `{#each}` (`agentKey`); si dos coinciden, la repetida lleva su
   * posición.
   *
   * @param list subagentes a mostrar.
   * @returns cada subagente con su clave de lista y su clave de identidad.
   */
  function keyedAgents(list: readonly SwarmAgent[]): { key: string; id: string; agent: SwarmAgent }[] {
    const seen = new Set<string>();
    return list.map((agent, index) => {
      const id = agentKey(agent);
      const key = seen.has(id) ? `${id}#${index}` : id;
      seen.add(key);
      return { key, id, agent };
    });
  }

  /** Un resalte cuyo subagente ya no está a la vista se suelta (y todo al desmontar), para no dejar un bloque encendido. */
  $effect(() => {
    const key = swarmFocus.key;
    if (key !== null && !rows.some((row) => row.id === key)) untrack(() => swarmFocus.point(null));
  });
  onDestroy(() => swarmFocus.point(null));

  /** Abre el detalle del turno y de los subagentes en el panel lateral. */
  function openNow(): void {
    if (!locked) openNowPanel();
  }

  /** Despliega o pliega el tablero dentro de la bandeja. */
  function fold(): void {
    if (!locked) onfold?.();
  }

  function inspect(id: string): void {
    dialogs.agent = id;
    dialogs.swarm = true;
  }

  function dismiss(id: string): void {
    swarmFocus.point(null, id);
    swarmDismissed.add(id);
  }

  /** Meta de una fila: herramientas y tokens. */
  function metaOf(agent: SwarmAgent): string {
    const parts = [`${agent.tools} herr.`];
    if (agent.tokens > 0) parts.push(`${Math.round(agent.tokens / 100) / 10}k tok`);
    return parts.join(' · ');
  }
</script>

{#snippet avatar(id: string, agent: SwarmAgent, hover: boolean)}
  <span
    class="slive__av num"
    role="presentation"
    data-state={agent.done === null ? 'live' : 'failed'}
    data-lit={swarmFocus.key === id}
    title={hover ? shortTitle(agent.label).text : undefined}
    onpointerenter={hover ? () => swarmFocus.point(id) : undefined}
    onpointerleave={hover ? () => swarmFocus.point(null, id) : undefined}
  >{agentInitials(agent)}</span>
{/snippet}

<section class="slive" data-role="swarm" data-open={open} data-locked={locked} data-failed={failed.length > 0} aria-label="Subagentes trabajando">
  <div class="slive__bar">
    <button class="slive__toggle hv" type="button" disabled={locked} title={locked ? 'Hay una acción pendiente' : 'Ver el detalle en «Ahora»'} onclick={openNow}>
      <span class="slive__avatars" aria-hidden="true">
        {#each rows.slice(0, MAX_CHIPS) as { key, id, agent } (key)}{@render avatar(id, agent, true)}{/each}
        {#if rows.length > MAX_CHIPS}<span class="slive__more">+{rows.length - MAX_CHIPS}</span>{/if}
      </span>
      <span class="slive__head">
        <span class="slive__line">
          <span class="slive__fig" aria-hidden="true"><Mascot mood={busy ? 'running' : 'ok'} {pose} size="xs" /></span>
          <span class="slive__who">{voice.assistant}</span>
          {#if agents.length > 0}<strong class="slive__count num" aria-hidden="true">{workingText(agents.length)}</strong>{/if}
          {#if failed.length > 0}<span class="chip num" data-tone="danger" aria-hidden="true">{failed.length} con fallo</span>{/if}
        </span>
        {#if lead}
          <span class="slive__ticker" aria-hidden="true">
            <b>{shortTitle(lead.label).text}</b>
            {#if lead.lastTool}<code class="slive__tool">{lead.lastTool}</code>{:else if recent[0]}<code class="slive__tool" title={recent[0].full}>{recent[0].text}</code>{/if}
            <span class="num">{elapsedText(lead.elapsedMs)}</span>
          </span>
          {#if recent.length > 1}
            <span class="slive__recent" aria-hidden="true">{#each recent.slice(1) as tool (tool.text)}<code title={tool.full}>{tool.text}</code>{/each}</span>
          {/if}
        {/if}
      </span>
      <span class="sr-only">{status}</span>
    </button>
    <button class="slive__fold hv" type="button" aria-expanded={open} aria-controls={open ? bodyId : undefined} disabled={locked} aria-label={open ? 'Plegar el tablero del swarm' : 'Desplegar el tablero del swarm'} title={locked ? 'Hay una acción pendiente' : open ? 'Plegar el tablero' : 'Desplegar el tablero'} onclick={fold}>
      <span class="slive__caret" aria-hidden="true">{#if open}<CaretDown size={14} weight="bold" />{:else}<CaretUp size={14} weight="bold" />{/if}</span>
    </button>
    <button class="btn slive__all" type="button" onclick={() => (dialogs.swarm = true)}>Ver todos</button>
  </div>
  {#if open}
    <div class="slive__body" id={bodyId}>
      <div class="slive__orch">
        <span class="slive__diamond" aria-hidden="true"></span>
        <strong>{voice.assistant}</strong><span class="slive__role">{busy ? 'orquestando' : 'en pausa'}</span>
        {#if text.trim() !== ''}<div class="slive__said"><Markdown source={preview} caret={busy} /></div>{/if}
      </div>
      <!-- Tablero: una tarjeta por subagente con su traza viva; la rejilla reparte el alto para que todas quepan sin scroll. -->
      <ul class="slive__board slive__list" aria-label="Tablero de subagentes" data-count={Math.min(rows.length, 12)}>
        {#each rows as { key, id, agent }, index (key)}
          {@const steps = agent.trace.slice(-TRACE_MAX)}
          <li
            class="slive__card"
            data-role="row"
            style:--i={index}
            data-state={agent.done === null ? 'live' : 'failed'}
            data-lit={swarmFocus.key === id}
            data-compact={(cardHeights[key] ?? Infinity) < CARD_COMPACT_PX}
            bind:clientHeight={cardHeights[key]}
            onpointerenter={() => swarmFocus.point(id)}
            onpointerleave={() => swarmFocus.point(null, id)}
            onfocusin={() => swarmFocus.point(id)}
            onfocusout={() => swarmFocus.point(null, id)}
          >
            <div class="slive__card-head">
              {@render avatar(id, agent, false)}
              <span class="slive__title" data-role="t"><b>{shortTitle(agent.label).text}</b>{#if agent.kind}<span class="slive__role">{agent.kind}</span>{/if}</span>
              <span class="slive__time num">{elapsedText(agent.elapsedMs)}</span>
            </div>
            <!-- Desenlace, o el paso en curso: con traza visible solo se muestra en la tarjeta compacta. -->
            <p class="slive__now" data-spare={agent.done === null && steps.length > 0}>
              <code>{agent.done !== null ? agent.summary || agent.done : steps.at(-1)?.label || agent.lastTool || 'Arrancando…'}</code>
            </p>
            {#if steps.length > 0}
              <ol class="slive__trace" aria-label="Pasos de {agent.label}">
                {#each steps as step, si (`${agent.trace.length - steps.length + si}:${step.label}`)}
                  <li class="slive__step" data-kind={step.kind} data-status={step.status ?? 'note'}>
                    <span class="slive__step-mark" aria-hidden="true"></span><span class="slive__step-text" title={step.detail || step.label}>{step.label}</span>
                  </li>
                {/each}
              </ol>
            {/if}
            <div class="slive__card-foot">
              <span class="slive__meta num" data-role="m">{metaOf(agent)}</span>
              <span class="slive__acts">
                <button class="btn btn--ghost" type="button" aria-label="Inspeccionar {agent.label}" onclick={() => inspect(id)}>Ver</button>
                {#if agent.done !== null}<button class="btn btn--ghost" type="button" aria-label="Quitar {agent.label} del swarm" onclick={() => dismiss(id)}>Quitar</button>{/if}
              </span>
            </div>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</section>

<style>
  @layer components {
    /* Una línea dentro de la bandeja: sin márgenes propios (los pone la bandeja) y con fichas pequeñas. */
    .slive { --av: 22px; flex: 1 1 16rem; min-width: 0; display: grid; margin: 0; background: var(--surface-2); border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--line)); border-radius: var(--pane-radius); overflow: hidden; }
    .slive[data-failed='true'] { border-color: color-mix(in srgb, var(--danger) 60%, var(--line)); }
    .slive__bar { display: flex; align-items: center; gap: var(--space-2); min-width: 0; padding: var(--space-1) var(--space-2); font-size: var(--fs-1); }
    .slive__toggle { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--space-3); padding: 1px var(--space-1); border-radius: var(--btn-radius); color: var(--fg-muted); text-align: left; }
    .slive__fold { flex: none; display: inline-flex; align-items: center; justify-content: center; inline-size: 24px; block-size: 24px; border-radius: var(--btn-radius); color: var(--fg-muted); }
    /* Avatares solapados con anillo: el anillo gira mientras el subagente trabaja; rojo fijo si falló. */
    .slive__avatars { flex: none; display: flex; align-items: center; padding-left: 6px; }
    .slive__av { position: relative; flex: none; display: grid; place-items: center; inline-size: var(--av); block-size: var(--av); margin-left: -6px; border-radius: 50%; color: var(--fg); background: var(--surface-1); font-size: 10px; font-weight: 800; letter-spacing: .02em; box-shadow: 0 0 0 2px var(--surface-2); }
    .slive__av::before { content: ''; position: absolute; inset: -1px; border-radius: 50%; border: 2px solid color-mix(in srgb, var(--accent) 25%, transparent); border-top-color: var(--accent); border-right-color: var(--accent); }
    .slive__av[data-state='live']::before { animation: slive-spin 1.1s linear infinite; }
    .slive__av[data-state='failed'] { color: var(--danger); }
    .slive__av[data-state='failed']::before { border-color: var(--danger); }
    .slive__av[data-lit='true'] { z-index: 1; transform: translateY(-3px); color: var(--bg); background: var(--accent); }
    @keyframes slive-spin { to { transform: rotate(1turn); } }
    .slive__more { margin-left: 4px; color: var(--fg-muted); font-size: 11px; font-weight: 700; }
    .slive__head { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--space-3); }
    .slive__line { flex: none; display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .slive__fig { flex: none; display: inline-flex; }
    .slive__who { flex: none; font-weight: 700; color: var(--accent-text); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .slive__count { color: var(--fg); font-size: var(--fs-2); }
    /* Ticker: qué hace ahora el último subagente; una línea con elipsis. */
    .slive__ticker { flex: 1 1 0; display: flex; align-items: baseline; gap: var(--space-2); min-width: 0; overflow: hidden; white-space: nowrap; }
    /* Herramientas anteriores de otros subagentes: solo con ancho de sobra. */
    .slive__recent { display: none; flex: 0 1 auto; min-width: 0; overflow: hidden; gap: var(--space-2); white-space: nowrap; }
    .slive__recent code { min-width: 0; overflow: hidden; color: var(--fg-muted); font-family: var(--font-mono); text-overflow: ellipsis; }
    .slive__ticker b { flex: none; max-width: 40%; overflow: hidden; color: var(--fg); text-overflow: ellipsis; }
    .slive__ticker code { min-width: 0; overflow: hidden; color: var(--accent-text); font-family: var(--font-mono); text-overflow: ellipsis; }
    /* Con una acción pendiente el swarm cede ancho: sin ticker ni «Ver todos», solo quién y cuántos. */
    .slive[data-locked='true'] :is(.slive__ticker, .slive__recent, .slive__all) { display: none; }
    .slive__caret { flex: none; display: inline-flex; color: var(--fg-muted); }
    .slive__all { flex: none; height: 24px; font-size: var(--fs-1); }
    /* Desplegado, el tablero ocupa una fila entera de la bandeja con alto acotado y sin scroll de página. */
    .slive[data-open='true'] { flex-basis: 100%; display: flex; flex-direction: column; }
    .slive__body { flex: none; display: flex; flex-direction: column; border-top: 1px solid var(--line); }
    .slive__orch { flex: none; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2); padding: var(--space-2) var(--space-3); background: color-mix(in srgb, var(--accent) 7%, var(--surface-2)); }
    .slive__diamond { flex: none; inline-size: 10px; block-size: 10px; background: var(--accent); transform: rotate(45deg); }
    .slive__role { color: var(--fg-muted); font-size: var(--fs-1); font-weight: 400; }
    .slive__said { flex-basis: 100%; min-width: 0; font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; max-height: 2.8em; overflow: hidden; }
    /* La rejilla reparte filas iguales en el alto disponible: con muchos subagentes las tarjetas encogen (y esconden la traza), no desbordan. */
    .slive__board { flex: none; block-size: min(34vh, 300px); min-height: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); grid-auto-rows: minmax(0, 1fr); gap: var(--space-2); margin: 0; padding: var(--space-2) var(--space-3) var(--space-3); overflow: hidden; list-style: none; }
    .slive__card { --av: 26px; position: relative; display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 0; padding: var(--space-2) var(--space-3); overflow: hidden; background: var(--surface-1); border: 1px solid var(--line-strong, var(--line)); border-radius: var(--btn-radius); animation: slive-card-in .34s cubic-bezier(.2, .7, .2, 1) both; animation-delay: calc(var(--i, 0) * 45ms); transition: transform .15s ease; }
    /* Barrido: una luz recorre el borde superior de las tarjetas que trabajan. */
    .slive__card[data-state='live']::after { content: ''; position: absolute; inset: 0 auto auto 0; inline-size: 35%; block-size: 2px; background: linear-gradient(90deg, transparent, var(--accent), transparent); animation: slive-sweep 1.8s linear infinite; animation-delay: calc(var(--i, 0) * -230ms); }
    .slive__card[data-state='failed'] { border-color: var(--danger); background: color-mix(in srgb, var(--danger) 8%, var(--surface-1)); }
    .slive__card[data-lit='true'] { border-color: var(--accent); transform: translateY(-2px); }
    .slive__card .slive__av { margin-left: 0; }
    .slive__card-head { flex: none; display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .slive__title { flex: 1; display: grid; min-width: 0; line-height: 1.2; }
    .slive__title b { overflow: hidden; color: var(--fg); font-size: var(--fs-2); text-overflow: ellipsis; white-space: nowrap; }
    .slive__title .slive__role { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .slive__time { flex: none; color: var(--fg); font: var(--fs-1) var(--font-mono); }
    .slive__now { flex: none; margin: 0; overflow: hidden; color: var(--accent-text); font: var(--fs-1) var(--font-mono); text-overflow: ellipsis; white-space: nowrap; }
    .slive__card[data-state='failed'] .slive__now { color: var(--danger); white-space: normal; }
    /* Traza: los pasos más nuevos abajo; si no caben, se pierden por arriba con un fundido. */
    .slive__trace { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 3px; margin: 0; padding: 0; overflow: hidden; list-style: none; -webkit-mask-image: linear-gradient(transparent, #000 18px); mask-image: linear-gradient(transparent, #000 18px); }
    .slive__step { flex: none; display: flex; align-items: baseline; gap: 6px; min-width: 0; color: var(--fg-muted); font: var(--fs-1)/1.35 var(--font-mono); animation: slive-step-in .28s ease-out both; }
    .slive__step-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .slive__step[data-kind='text'] { font-family: var(--font-ui); font-style: italic; }
    .slive__step[data-kind='text'] .slive__step-text { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
    .slive__step-mark { flex: none; inline-size: 7px; block-size: 7px; background: var(--line-strong, var(--line)); }
    .slive__step[data-status='done'] .slive__step-mark { background: var(--ok); }
    .slive__step[data-status='failed'] { color: var(--danger); }
    .slive__step[data-status='failed'] .slive__step-mark { background: var(--danger); }
    .slive__step[data-status='note'] .slive__step-mark { background: transparent; border: 1px solid var(--line-strong, var(--line)); }
    .slive__step[data-status='running'] { color: var(--fg); font-weight: 600; }
    .slive__step[data-status='running'] .slive__step-mark { background: var(--accent); animation: slive-blink 1s steps(1) infinite; }
    .slive__card-foot { flex: none; display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .slive__meta { flex: 1; min-width: 0; overflow: hidden; color: var(--fg-muted); font-size: var(--fs-1); text-overflow: ellipsis; white-space: nowrap; }
    .slive__acts { flex: none; display: flex; gap: 2px; }
    .slive__acts .btn { height: 22px; padding-inline: 6px; font-size: var(--fs-1); }
    /* Tarjeta baja (muchos subagentes): cabecera y paso actual; la traza y el pie se esconden. */
    .slive__now[data-spare='true'] { display: none; }
    .slive__card[data-compact='true'] :is(.slive__trace, .slive__card-foot) { display: none; }
    .slive__card[data-compact='true'] .slive__now { display: block; }
    @keyframes slive-card-in { from { opacity: 0; transform: translateY(10px) scale(.97); } }
    @keyframes slive-step-in { from { opacity: 0; transform: translateY(6px); } }
    @keyframes slive-sweep { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
    @keyframes slive-blink { 50% { opacity: 0; } }
    @container chat (max-width: 520px) {
      .slive__avatars { display: none; }
    }
    @container chat (min-width: 820px) {
      .slive__recent { display: flex; }
    }
    @media (prefers-reduced-motion: reduce) {
      .slive__av[data-state='live']::before, .slive__card, .slive__card[data-state='live']::after, .slive__step, .slive__step[data-status='running'] .slive__step-mark { animation: none; }
      .slive__card { transition: none; }
    }
  }
</style>
