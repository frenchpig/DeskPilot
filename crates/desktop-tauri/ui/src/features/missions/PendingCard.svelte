<script lang="ts">
  import Check from 'phosphor-svelte/lib/Check';
  import Question from 'phosphor-svelte/lib/Question';
  import ShieldWarning from 'phosphor-svelte/lib/ShieldWarning';
  import X from 'phosphor-svelte/lib/X';
  import type { MissionsController } from './controller.svelte.ts';
  import { laneName } from './derive.ts';
  import { questionKey, questionsOf, type Mission, type Pending } from './model.ts';

  interface Props { ctl: MissionsController; mission: Mission; pending: Pending; index: number; total: number; chosen: boolean }
  let { ctl, mission, pending, index, total, chosen }: Props = $props();

  const questions = $derived(questionsOf(pending));
  let answers = $state<string[]>([]);
  let denying = $state(false);
  let reason = $state('');
  const complete = $derived(questions.length > 0 && questions.every((_, i) => (answers[i] ?? '').trim() !== ''));
  const who = $derived(laneName(mission, pending.task_id) || 'agente');
  const title = $derived(pending.question ? 'Pregunta' : pending.tool || 'Permiso');

  /** Resumen legible de lo que pide la herramienta: el comando o los pares clave-valor recortados. */
  const detail = $derived.by(() => {
    const input = pending.input;
    if (typeof input.command === 'string') return input.command;
    if (typeof input.file_path === 'string') return input.file_path;
    const entries = Object.entries(input).filter(([k]) => k !== 'description');
    return entries.map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n');
  });
  const description = $derived(typeof pending.input.description === 'string' ? pending.input.description : '');

  function submitQuestions(event: SubmitEvent): void {
    event.preventDefault();
    if (complete) void ctl.answer(pending, answers);
  }

  function submitDeny(event: SubmitEvent): void {
    event.preventDefault();
    void ctl.allow(pending, false, reason);
  }
</script>

<article class="card" data-kind={pending.question ? 'question' : 'permission'} data-chosen={chosen} aria-label="{title} de {who}">
  <button class="card__head hv" type="button" aria-expanded={chosen} onclick={() => (ctl.card = index)}>
    <span class="card__icon">{#if pending.question}<Question size={14} weight="bold" aria-hidden="true" />{:else}<ShieldWarning size={14} weight="fill" aria-hidden="true" />{/if}</span>
    <span class="card__who">{who}</span>
    <span class="card__what">{title}</span>
    {#if total > 1}<span class="card__pos num">{index + 1}/{total}</span>{/if}
  </button>
  {#if chosen}
    <div class="card__body">
      {#if pending.question}
        <form class="qs" onsubmit={submitQuestions}>
          {#each questions as q, i}
            <fieldset class="q">
              <legend class="q__text">{q.question}</legend>
              {#if q.options.length > 0}
                <div class="q__opts" role="group" aria-label="Opciones de {q.question}">
                  {#each q.options as option}
                    <button class="btn q__opt" type="button" aria-pressed={answers[i] === option} onclick={() => (answers[i] = option)}>{option}</button>
                  {/each}
                </div>
              {/if}
              <input class="field" type="text" aria-label={q.options.length > 0 ? `${q.question} (otra respuesta)` : q.question} placeholder={q.options.length > 0 ? 'O escribe otra respuesta' : 'Tu respuesta'} bind:value={answers[i]} data-key={questionKey(q)} />
            </fieldset>
          {/each}
          <div class="card__actions">
            <button class="btn btn--primary" type="submit" disabled={ctl.busy || !complete}>Enviar respuestas</button>
            {#if !complete}<span class="card__hint">Responde todas las preguntas para enviar.</span>{/if}
          </div>
        </form>
      {:else}
        {#if description}<p class="card__desc">{description}</p>{/if}
        {#if detail}<pre class="card__code">{detail}</pre>{/if}
        {#if denying}
          <form class="card__actions" onsubmit={submitDeny}>
            <input class="field card__reason" type="text" aria-label="Motivo para denegar" placeholder="Motivo (opcional)" bind:value={reason} />
            <button class="btn btn--danger" type="submit" disabled={ctl.busy}>Denegar</button>
            <button class="btn" type="button" onclick={() => (denying = false)}>Volver</button>
          </form>
        {:else}
          <div class="card__actions">
            <button class="btn btn--primary" type="button" disabled={ctl.busy} onclick={() => void ctl.allow(pending, true)}><Check size={14} weight="bold" aria-hidden="true" />Permitir</button>
            <button class="btn btn--danger" type="button" disabled={ctl.busy} onclick={() => void ctl.allow(pending, false)}><X size={14} weight="bold" aria-hidden="true" />Denegar</button>
            <button class="btn" type="button" disabled={ctl.busy} onclick={() => (denying = true)}>Denegar con motivo</button>
          </div>
        {/if}
      {/if}
    </div>
  {/if}
</article>

<style>
  @layer components {
    .card { display: grid; background: var(--surface-2); border: 1px solid color-mix(in srgb, var(--warn) 40%, var(--line)); border-radius: var(--pane-radius); overflow: hidden; }
    .card__head { display: flex; align-items: center; gap: var(--space-2); width: 100%; padding: var(--space-2) var(--space-3); text-align: left; font-size: var(--fs-2); }
    .card__icon { display: inline-grid; place-items: center; color: var(--warn); }
    .card__who { font-weight: 600; }
    .card__what { color: var(--fg-muted); font-family: var(--font-mono); font-size: var(--fs-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .card__pos { margin-left: auto; color: var(--fg-subtle); font-size: var(--fs-1); }
    .card__body { display: grid; gap: var(--space-3); padding: 0 var(--space-3) var(--space-3); }
    .card__desc { font-size: var(--fs-2); color: var(--fg-muted); }
    .card__code { margin: 0; padding: var(--space-2) var(--space-3); max-height: 140px; overflow: auto; font: var(--fs-1) / 1.5 var(--font-mono); white-space: pre-wrap; overflow-wrap: anywhere; background: var(--code-bg, var(--surface-3)); border-radius: var(--chip-radius); }
    .card__actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
    .card__reason { flex: 1 1 160px; width: auto; }
    .card__hint { font-size: var(--fs-1); color: var(--fg-muted); }
    .qs { display: grid; gap: var(--space-3); }
    .q { display: grid; gap: var(--space-2); border: 0; padding: 0; min-width: 0; }
    .q__text { font-size: var(--fs-2); font-weight: 600; padding: 0; margin-bottom: var(--space-1); }
    .q__opts { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .q__opt[aria-pressed='true'] { color: var(--sel-row-fg, var(--fg)); background: var(--sel-row-bg, var(--accent-soft)); border-color: var(--accent); }
  }
</style>
