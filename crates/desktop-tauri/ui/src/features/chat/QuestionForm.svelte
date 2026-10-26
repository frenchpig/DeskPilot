<script lang="ts">
  import Question from 'phosphor-svelte/lib/Question';
  import { untrack } from 'svelte';
  import type { Interaction } from '../../lib/types.ts';
  import { answerQuestions, cancelQuestions } from './actions.ts';
  import { collectAnswers, isComplete, questionViews, togglePick, typeOther, type QuestionState } from './interactions.ts';

  interface Props { interaction: Interaction; pending: number }
  let { interaction, pending }: Props = $props();

  const questions = $derived(questionViews(interaction));
  /** El formulario se recrea por interacción (`{#key}` en `ChatView`): el estado parte de sus preguntas. */
  let states = $state<QuestionState[]>(untrack(() => questionViews(interaction)).map(() => ({ picks: [], other: '' })));
  let busy = $state(false);
  const complete = $derived(isComplete(states));

  function pick(q: number, label: string): void {
    states[q] = togglePick(states[q], label, questions[q].multi);
  }

  function write(q: number, value: string): void {
    states[q] = typeOther(states[q], value, questions[q].multi);
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!complete || busy) return;
    busy = true;
    await answerQuestions(interaction, collectAnswers(questions, states));
    busy = false;
  }

  function cancel(): void {
    void cancelQuestions(interaction);
  }

  /** Esc cancela la pregunta, salvo que un diálogo modal esté encima. */
  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && !e.isComposing && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      cancel();
    }
  }
</script>

<svelte:window {onkeydown} />

<form class="qform pop" onsubmit={submit} aria-labelledby="qform-{interaction.id}" data-kind="question">
  <header class="qform__head">
    <Question size={18} weight="fill" aria-hidden="true" />
    <h3 id="qform-{interaction.id}" class="qform__title">El agente necesita una decisión</h3>
    {#if pending > 1}<span class="chip" data-tone="warn">{pending - 1} más en espera</span>{/if}
  </header>
  <div class="qform__body">
    {#each questions as q, qi (qi)}
      <fieldset class="q">
        <legend class="q__legend">
          {#if q.header}<span class="chip" data-tone="accent">{q.header}</span>{/if}
          {q.question}
          {#if q.multi}<span class="q__multi">(puedes elegir varias)</span>{/if}
        </legend>
        <div class="q__opts">
          {#each q.options as opt (opt.label)}
            <label class="opt hv">
              <input
                type={q.multi ? 'checkbox' : 'radio'}
                name="q{qi}-{interaction.id}"
                checked={states[qi]?.picks.includes(opt.label) ?? false}
                onchange={() => pick(qi, opt.label)}
              />
              <span class="opt__text"><span class="opt__label">{opt.label}</span>{#if opt.description}<span class="opt__desc">{opt.description}</span>{/if}</span>
            </label>
          {/each}
          <label class="other">
            <span class="other__label">{q.secret ? 'Respuesta secreta' : 'Otra (opcional)'}</span>
            <input
              class="field other__input"
              type={q.secret ? 'password' : 'text'}
              name="other{qi}-{interaction.id}"
              autocomplete="off"
              spellcheck="false"
              value={states[qi]?.other ?? ''}
              oninput={(e) => write(qi, e.currentTarget.value)}
            />
          </label>
        </div>
      </fieldset>
    {/each}
  </div>
  <div class="qform__actions">
    <button class="btn btn--primary" type="submit" disabled={!complete || busy}>Enviar respuestas</button>
    <button class="btn" type="button" onclick={cancel}>Cancelar <span class="kbd">Esc</span></button>
    <p class="qform__hint" aria-live="polite">{complete ? 'Listo para enviar.' : 'Responde cada pregunta con una opción o con tu propio texto.'}</p>
  </div>
</form>

<style>
  @layer components {
    .qform { margin: 0 var(--space-4) var(--space-3); padding: var(--space-3) var(--space-4); background: var(--surface-2); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: var(--pane-shadow); display: flex; flex-direction: column; max-height: min(40vh, 420px); overflow: hidden; }
    .qform__head { flex: none; display: flex; align-items: center; gap: var(--space-2); color: var(--info); }
    .qform__title { flex: 1; font-size: var(--fs-3); color: var(--fg); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .qform__body { display: grid; gap: var(--space-3); margin-top: var(--space-3); overflow-y: auto; min-height: 0; padding-right: var(--space-1); }
    .q { border: 0; padding: 0; min-width: 0; }
    .q__legend { padding: 0; margin-bottom: var(--space-2); font-size: var(--fs-2); font-weight: 600; }
    .q__legend .chip { margin-right: 4px; }
    .q__multi { font-weight: 400; color: var(--fg-muted); }
    .q__opts { display: grid; gap: 4px; }
    .opt { display: flex; gap: var(--space-2); align-items: flex-start; padding: 6px var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); cursor: pointer; background: var(--surface-1); }
    .opt:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
    .opt input { margin-top: 3px; accent-color: var(--accent); color-scheme: inherit; flex: none; }
    .opt__text { display: grid; gap: 1px; min-width: 0; }
    .opt__label { font-size: var(--fs-2); font-weight: 600; }
    .opt__desc { font-size: var(--fs-1); color: var(--fg-muted); }
    .other { display: grid; gap: 4px; padding: 0 var(--space-1); }
    .other__label { font-size: var(--fs-1); color: var(--fg-muted); }
    .qform__actions { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-3); margin-top: var(--space-3); }
    .qform__hint { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
