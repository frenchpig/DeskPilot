<!-- Ficha individual del swarm: presenta únicamente actividad atribuida al encargo seleccionado. -->
<script lang="ts">
  import type { AgentActivity, SwarmAgent } from './model.ts';
  import { elapsed, shortTokens } from './calc.ts';
  import { clock } from './feed.svelte.ts';

  let { agent, events, at }: { agent: SwarmAgent; events: AgentActivity[]; at: number } = $props();
  let query = $state('');
  let filter = $state('all');
  let expanded = $state<Record<string, boolean>>({});
  let last: HTMLDivElement | undefined = $state();
  const LABELS: Record<string, string> = { assignment: 'Encargo', started: 'Inicio', tool: 'Herramienta', result: 'Resultado de herramienta', error: 'Error', message: 'Mensaje', finished: 'Finalización' };
  const STATUS: Record<string, string> = { completed: 'Terminado', failed: 'Falló', errored: 'Falló', killed: 'Detenido', stopped: 'Detenido', shutdown: 'Detenido', interrupted: 'Seguimiento interrumpido', notFound: 'No disponible' };
  const visible = $derived(events.filter((e) =>
    (filter === 'all' || (filter === 'tools' ? ['tool', 'result', 'error'].includes(e.kind) : e.kind === filter)) &&
    `${e.text} ${e.toolName ?? ''} ${e.file ?? ''}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const files = $derived([...new Set(events.map((e) => e.file).filter((file): file is string => !!file))]);
  const errors = $derived(events.filter((e) => e.kind === 'error').length);
  const age = $derived(agent.done === null ? Math.max(0, clock.now - at) : 0);
  $effect(() => agent.done === null ? clock.watch() : undefined);

  /** Relaciona una salida con su invocación por ID; nunca por cercanía o por nombre. */
  function toolFor(event: AgentActivity): string {
    return event.toolName || (event.toolId ? events.find((e) => e.kind === 'tool' && e.toolId === event.toolId)?.toolName : '') || '';
  }

  /** Conserva la expansión aunque llegue un snapshot nuevo o cambie el filtro. */
  function eventKey(event: AgentActivity): string {
    return event.id || `${event.at}:${event.kind}:${events.indexOf(event)}`;
  }

  /** Presenta parámetros JSON legibles; una captura parcial conserva el texto recibido. */
  function content(event: AgentActivity): string {
    if (event.kind !== 'tool' && event.kind !== 'assignment') return event.text;
    const source = event.kind === 'tool' ? event.text.slice(event.text.indexOf('\n') + 1) : event.text;
    try { return JSON.stringify(JSON.parse(source), null, 2); } catch { return event.text; }
  }
</script>

<section class="inspector" aria-label="Detalle del subagente">
  <header>
    <h3>{agent.label}</h3>
    <p class="meta">{agent.kind || 'Subagente'} · {agent.done === null ? 'Trabajando' : STATUS[agent.done] ?? agent.done} · {elapsed((agent.elapsedMs + age) / 1000)}</p>
    <p class="meta">{agent.tools} herramientas informadas · {shortTokens(agent.tokens)} tokens informados · {errors} {errors === 1 ? 'error registrado' : 'errores registrados'}</p>
    {#if agent.done === null}<p>Actividad actual: {agent.lastTool || 'El proveedor no informa una herramienta activa.'}</p>{/if}
  </header>
  {#if agent.summary}<section aria-label="Resultado del subagente"><h4>Resultado</h4><p class="result">{agent.summary}</p></section>{/if}
  {#if agent.streaming}<section aria-label="Mensaje en curso"><h4>Mensaje en curso</h4><p class="result">{agent.streaming}</p></section>{/if}
  {#if agent.trace.length > 0}
    <details><summary>Registro del proveedor ({agent.trace.length})</summary><ol class="timeline">
      {#each agent.trace as step, i (i)}<li class="trace" data-error={step.status === 'failed'}><strong>{step.label}</strong>{#if step.detail}<pre>{step.detail}</pre>{/if}</li>{/each}
    </ol></details>
  {/if}
  {#if files.length > 0}<details><summary>Archivos mencionados por herramientas ({files.length})</summary><ul>{#each files as file (file)}<li><code>{file}</code></li>{/each}</ul><p class="meta">Una mención puede corresponder a lectura o edición; no implica que el archivo haya cambiado.</p></details>{/if}
  <div class="filters">
    <label>Buscar en la actividad<input class="field" type="search" bind:value={query} placeholder="Comando, archivo o mensaje" /></label>
    <label>Mostrar<select class="field" bind:value={filter}><option value="all">Toda la actividad</option><option value="assignment">Encargo</option><option value="tools">Herramientas y salidas</option><option value="message">Mensajes</option><option value="error">Errores</option></select></label>
    <button class="btn" type="button" onclick={() => last?.scrollIntoView({ block: 'nearest' })}>Ir al último evento</button>
  </div>
  <p class="meta" role="status">{visible.length} de {events.length} eventos disponibles{agent.done === null ? ' · actualización en vivo' : ''}.</p>
  <ol class="timeline" aria-label="Actividad del subagente">
    {#each visible as event (eventKey(event))}
      <li class="trace" data-error={event.kind === 'error'}>
        <header><strong>{LABELS[event.kind] ?? event.kind}{toolFor(event) ? ` · ${toolFor(event)}` : ''}</strong><time>{new Date(event.at * 1000).toLocaleTimeString()}</time></header>
        {#if event.file}<p class="meta"><code>{event.file}</code></p>{/if}
        <details open={expanded[eventKey(event)] ?? (event.kind === 'error' || event.kind === 'assignment')}>
          <summary onclick={(e) => { e.preventDefault(); expanded[eventKey(event)] = !(expanded[eventKey(event)] ?? (event.kind === 'error' || event.kind === 'assignment')); }}>{event.kind === 'tool' ? 'Ver parámetros' : 'Ver contenido'}</summary>
          <pre>{content(event)}</pre>
        </details>
        {#if event.truncated}<p class="meta">Contenido recortado a 4000 caracteres.</p>{/if}
      </li>
    {:else}<li class="empty">{events.length ? 'No hay eventos que coincidan con estos filtros.' : 'El proveedor aún no entregó actividad detallada para este encargo. Los contadores y el resultado se muestran cuando están disponibles.'}</li>{/each}
  </ol>
  <div bind:this={last}></div>
  <details><summary>Información de seguimiento</summary><p class="meta">Subagente: {agent.id || 'No informado'} · Encargo: {agent.toolUseId || 'No informado'}</p><p class="meta">Registro reciente: hasta 200 eventos por identificador y 512 por conversación. Los proveedores no siempre entregan cada herramienta o salida. Los mensajes anteriores a esta captura no se reconstruyen.</p></details>
</section>

<style>
  @layer components {
    .inspector { display: grid; gap: var(--space-4); min-width: 0; }
    header, section { display: grid; gap: var(--space-2); }
    h3 { font-size: var(--fs-4); overflow-wrap: anywhere; }
    h4 { font-size: var(--fs-2); }
    .meta, time { font-size: var(--fs-1); color: var(--fg-muted); overflow-wrap: anywhere; }
    .result, pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    .filters { display: flex; flex-wrap: wrap; align-items: end; gap: var(--space-2); }
    label { display: grid; gap: var(--space-1); min-width: 0; }
    label:first-child { flex: 1; min-width: 12rem; }
    .timeline { display: grid; gap: var(--space-3); }
    .trace { border-left: 2px solid var(--line-strong); padding: var(--space-2) var(--space-3); min-width: 0; }
    .trace[data-error='true'] { border-color: var(--danger); }
    .trace header { display: flex; flex-wrap: wrap; justify-content: space-between; font-size: var(--fs-2); }
    summary { cursor: pointer; padding-block: var(--space-2); }
    pre { font-size: var(--fs-1); background: var(--code-bg); padding: var(--space-2); }
    code { overflow-wrap: anywhere; }
    .empty { color: var(--fg-muted); }
  }
</style>
