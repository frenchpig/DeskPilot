<script lang="ts">
  import ArrowRight from 'phosphor-svelte/lib/ArrowRight';
  import Check from 'phosphor-svelte/lib/Check';
  import Circle from 'phosphor-svelte/lib/Circle';
  import { settings } from '../../lib/stores/index.ts';
  import Box from './Box.svelte';
  import { baseName, longElapsed, phaseMs, topFiles } from './calc.ts';
  import { clock } from './feed.svelte.ts';
  import KindMark from './KindMark.svelte';
  import { KINDS, type PanelData, type StepStatus } from './model.ts';

  let { data, at, cursor = false }: { data: PanelData; /** Reloj local (ms) de la lectura de los paneles. */ at: number; /** Sesión de Cursor: F8 abre la biblioteca si no hay borrador. */ cursor?: boolean } = $props();

  const STATUS_TEXT: Record<StepStatus, string> = { done: 'hecho', active: 'en curso', pending: 'pendiente' };
  const total = $derived(data.plan.length);
  const done = $derived(data.plan.filter((s) => s.status === 'done').length);
  const running = $derived(data.plan.some((s) => s.status === 'active'));
  const sinceRead = $derived(Math.max(0, clock.now - at));

  $effect(() => (running ? clock.watch() : undefined));

  /** Fase que corresponde al paso `i`: el servicio las envía en el mismo orden que el plan. */
  const phaseAt = (i: number) => data.phases[i];
  const worked = (i: number): boolean => {
    const p = phaseAt(i);
    return !!p && (p.tools > 0 || p.agents.length > 0);
  };
</script>

<Box id="plan" title="Plan" meta={total > 0 ? `${done} de ${total}` : ''} tone={running ? 'live' : 'plain'}>
  {#if total === 0 && !data.planMarkdown}
    <p class="box__empty">{cursor ? 'Cursor: ' : ''}<span class="kbd">{settings.keymap.label('plans')}</span> abre los planes de este proyecto.</p>
  {:else if total === 0}
    <div class="plan__md">{data.planMarkdown}</div>
    {#if data.planReview}<p class="box__empty">Revisa la tarjeta del chat para aceptar o rechazar.</p>{/if}
  {:else}
    <div class="plan__bar bar" role="presentation" style:--p={done / total}><div class="plan__fill bar__fill"></div></div>
    <ol class="steps">
      {#each data.plan as step, i}
        {@const phase = phaseAt(i)}
        {@const ms = phase ? phaseMs(phase, sinceRead) : null}
        <li class="step" data-status={step.status}>
          <span class="step__icon">
            {#if step.status === 'done'}<Check size={14} weight="bold" aria-hidden="true" />
            {:else if step.status === 'active'}<ArrowRight size={14} weight="bold" aria-hidden="true" />
            {:else}<Circle size={14} aria-hidden="true" />{/if}
          </span>
          <div class="step__main">
            <p class="step__title">
              <span class="step__text"><span class="step__n num">Fase {i + 1}</span> {step.title}<span class="sr-only"> ({STATUS_TEXT[step.status]})</span></span>
              {#if ms !== null}<span class="step__time num">{longElapsed(ms)}</span>{/if}
            </p>
            {#if worked(i) && phase}
              <p class="step__chips">
                {#each KINDS.filter((k) => phase.kinds[k]) as k}<span class="step__chip num"><KindMark kind={k} />{phase.kinds[k]}</span>{/each}
                {#if phase.added + phase.removed > 0}<span class="step__delta num"><span class="ok">+{phase.added}</span> <span class="del">−{phase.removed}</span></span>{/if}
              </p>
              {#if Object.keys(phase.files).length > 0}
                <p class="step__files" title={Object.keys(phase.files).join(', ')}>{topFiles(phase.files, 3).map(([f, n]) => (n > 1 ? `${baseName(f)}×${n}` : baseName(f))).join(' · ')}</p>
              {/if}
              {#each phase.agents as a}
                <div class="step__agent" data-done={a.done}>
                  <p class="step__agent-head"><span>{a.done ? '✓' : '◐'}</span> <span class="step__agent-name">{a.label}</span>{#if a.model}<span class="chip">{a.model}</span>{/if}</p>
                  {#if a.done && a.said}<p class="step__said">“{a.said.split('\n').filter((l) => l.trim()).slice(0, 2).join(' ⏎ ')}”</p>{/if}
                </div>
              {/each}
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  {/if}
</Box>

<style>
  @layer components {
    .plan__bar { --bar-color: var(--ok); height: 3px; }
    .steps { display: grid; gap: var(--space-2); }
    .step { display: flex; gap: var(--space-2); align-items: flex-start; font-size: var(--fs-2); color: var(--fg-muted); }
    .step__icon { display: inline-flex; margin-top: 3px; flex: none; }
    .step__main { flex: 1; min-width: 0; display: grid; gap: 2px; }
    .step__title { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); }
    .step__n { font-size: var(--fs-1); color: var(--fg-subtle); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .step__time { flex: none; font-size: var(--fs-1); color: var(--fg-subtle); }
    .step[data-status='done'] .step__icon { color: var(--ok); }
    .step[data-status='active'] { color: var(--fg); }
    .step[data-status='active'] .step__text { font-weight: 600; }
    .step[data-status='active'] .step__icon { color: var(--accent-text); }
    .step__chips { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); font-size: var(--fs-1); color: var(--fg-muted); }
    .step__chip { display: inline-flex; align-items: center; gap: 3px; }
    .step__delta .ok { color: var(--ok); }
    .step__delta .del { color: var(--danger); }
    .step__files { font-family: var(--font-mono); font-size: var(--fs-1); color: var(--warn); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .step__agent { font-size: var(--fs-1); }
    .step__agent-head { display: flex; align-items: center; gap: 6px; color: var(--fg-muted); }
    .step__agent[data-done='false'] .step__agent-head { color: var(--accent-text); }
    .step__agent-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .step__said { color: var(--fg-subtle); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .plan__md { font-size: var(--fs-2); color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 12rem; overflow: auto; }
  }
</style>
