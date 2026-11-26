<script lang="ts">
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import Question from 'phosphor-svelte/lib/Question';
  import { onDestroy, tick, untrack } from 'svelte';
  import type { Interaction } from '../../lib/types.ts';
  import { answerQuestions, cancelQuestions } from './actions.ts';
  import { answerText, collectAnswers, isComplete, questionViews, togglePick, typeOther } from './interactions.ts';
  import { answered, dropDraft, hasReview, KEYED_OPTIONS, loadDraft, nextStep, saveDraft, sheetKey, type SheetAction } from './question-sheet.ts';

  interface Props { interaction: Interaction; pending: number }
  let { interaction, pending }: Props = $props();

  /** Pausa entre elegir una opción simple y pasar a la siguiente pregunta: deja ver la elección. */
  const ADVANCE_MS = 180;

  let root = $state<HTMLElement>();
  const questions = $derived(questionViews(interaction));
  const count = $derived(questions.length);
  const review = $derived(hasReview(count));
  /**
   * La hoja se recrea por interacción (`{#key}` en `ChatView`) y recupera su borrador. Nace desplegada pero sin robar el
   * foco a quien escribe (eso lo decide `ChatView`): las teclas solo actúan con el foco dentro del dock.
   */
  let draft = $state(untrack(() => loadDraft(interaction.id, questionViews(interaction).length)));
  let busy = $state(false);
  let confirming = $state(false);
  /** Opción señalada (puntero o foco) para la vista previa. */
  let pointed = $state(-1);
  let advanceTimer: ReturnType<typeof setTimeout> | undefined;

  const complete = $derived(isComplete(draft.states));
  const done = $derived(draft.states.filter(answered).length);
  const current = $derived(draft.step < count ? questions[draft.step] : null);
  const preview = $derived.by(() => {
    if (!current) return '';
    const picked = current.options.findIndex((o) => draft.states[draft.step]?.picks.includes(o.label));
    return current.options[pointed >= 0 ? pointed : picked]?.preview ?? '';
  });
  const hasPreview = $derived(current?.options.some((o) => o.preview) ?? false);
  const hint = $derived(busy ? 'Enviando…' : complete ? 'Listo para enviar.' : `${done} de ${count} respondidas.`);

  $effect(() => {
    const snapshot = { states: draft.states, step: draft.step, minimized: draft.minimized };
    untrack(() => saveDraft(interaction.id, snapshot));
  });

  onDestroy(() => clearTimeout(advanceTimer));

  /** Lleva el foco al primer control del paso visible (o al botón de reanudar si está minimizada). */
  async function focusStep(): Promise<void> {
    await tick();
    const target = draft.minimized
      ? root?.querySelector<HTMLElement>('.qsheet__resume')
      : root?.querySelector<HTMLElement>('.opt input:checked, .opt input, .other__input, .qsheet__review button');
    target?.focus({ preventScroll: true });
  }

  function go(step: number): void {
    clearTimeout(advanceTimer);
    draft.step = Math.max(0, Math.min(step, review ? count : count - 1));
    pointed = -1;
    confirming = false;
    void focusStep();
  }

  function pick(label: string): void {
    const q = current;
    if (!q) return;
    draft.states[draft.step] = togglePick(draft.states[draft.step], label, q.multi);
    if (q.multi || !review) return;
    clearTimeout(advanceTimer);
    advanceTimer = setTimeout(() => go(nextStep(draft.states, draft.step)), ADVANCE_MS);
  }

  function write(value: string): void {
    const q = current;
    if (q) draft.states[draft.step] = typeOther(draft.states[draft.step], value, q.multi);
  }

  /** Enter: avanza a la siguiente pregunta pendiente o envía si ya está todo. */
  function advance(): void {
    if (review && draft.step < count) {
      if (answered(draft.states[draft.step])) go(nextStep(draft.states, draft.step));
      return;
    }
    void submit();
  }

  async function submit(event?: SubmitEvent): Promise<void> {
    event?.preventDefault();
    if (!complete || busy) return;
    busy = true;
    await answerQuestions(interaction, collectAnswers(questions, draft.states));
    dropDraft(interaction.id);
    busy = false;
  }

  /** Descartar pide confirmación si ya hay respuestas, para no perderlas por un clic. */
  function discard(): void {
    if (done > 0 && !confirming) {
      confirming = true;
      return;
    }
    dropDraft(interaction.id);
    void cancelQuestions(interaction);
  }

  function setMinimized(value: boolean): void {
    draft.minimized = value;
    confirming = false;
    void focusStep();
  }

  function apply(action: SheetAction): void {
    if (action.type === 'minimize') setMinimized(true);
    else if (action.type === 'next') advance();
    else if (action.type === 'back') go(draft.step - 1);
    else if (current && action.index < current.options.length) pick(current.options[action.index].label);
  }

  function onkeydown(e: KeyboardEvent): void {
    if (busy || draft.minimized) return;
    const action = sheetKey(e);
    if (!action) return;
    e.preventDefault();
    apply(action);
  }

  /** Texto de la respuesta en la revisión; las secretas no se muestran. */
  function shown(index: number): string {
    const text = answerText(draft.states[index]);
    if (!text) return 'Sin responder';
    return questions[index].secret ? '••••••' : text;
  }
</script>

<svelte:window {onkeydown} />

{#if draft.minimized}
  <div class="qsheet qsheet--min" data-role="sheet-min" bind:this={root} role="group" aria-label="Pregunta pendiente minimizada" data-kind="question">
    <Question size={16} weight="fill" aria-hidden="true" />
    <span class="qsheet__min-text"><strong>El agente espera tu decisión</strong> · {done}/{count} · {questions[Math.min(draft.step, count - 1)]?.question}</span>
    {#if pending > 1}<span class="chip" data-tone="warn">{pending - 1} en cola</span>{/if}
    <button class="btn btn--primary qsheet__resume" type="button" onclick={() => setMinimized(false)}>Responder</button>
  </div>
{:else}
  <form class="qform qsheet pop" data-role="sheet" bind:this={root} onsubmit={submit} aria-labelledby="qform-{interaction.id}" data-kind="question">
    <header class="qsheet__head">
      <span class="qsheet__mark" aria-hidden="true"><Question size={16} weight="fill" /></span>
      <h3 id="qform-{interaction.id}" class="qform__title">El agente necesita una decisión</h3>
      {#if count > 1}<span class="qsheet__count num">{Math.min(draft.step + 1, count)} de {count}</span>{/if}
      {#if pending > 1}<span class="chip" data-tone="warn">{pending - 1} en cola</span>{/if}
      <button class="btn btn--ghost qsheet__minimize" type="button" onclick={() => setMinimized(true)} title="Minimizar (la pregunta sigue pendiente)">
        <CaretDown size={14} aria-hidden="true" /> Minimizar <span class="kbd">Esc</span>
      </button>
    </header>

    {#if count > 1}
      <!-- Cada paso es un tramo de la barra de progreso: se llena al responder y se enciende el actual. -->
      <nav class="qsheet__steps" aria-label="Preguntas">
        {#each questions as q, i (i)}
          <button type="button" class="qsheet__step" aria-current={draft.step === i ? 'step' : undefined} data-done={answered(draft.states[i])} onclick={() => go(i)}>
            <span class="qsheet__step-n" aria-hidden="true">{i + 1}</span>{q.header || `Pregunta ${i + 1}`}
          </button>
        {/each}
        <button type="button" class="qsheet__step" aria-current={draft.step === count ? 'step' : undefined} data-done={complete} onclick={() => go(count)}>Revisar</button>
      </nav>
    {/if}

    <div class="qsheet__body" data-role="sheet-body">
    {#if current}
      {@const qi = draft.step}
      <fieldset class="q">
        <legend class="q__legend">
          {#if current.header}<span class="chip q__tag" data-tone="accent">{current.header}</span>{/if}
          <span class="q__text">{current.question}</span>
          {#if current.multi}<span class="q__help">Puedes elegir varias.</span>{/if}
        </legend>
        <div class="qsheet__grid" data-preview={hasPreview}>
          <div class="q__opts">
            {#each current.options as opt, oi (opt.label)}
              <label class="opt hv" data-role="opt" onpointerenter={() => (pointed = oi)} onpointerleave={() => (pointed = -1)}>
                <input
                  type={current.multi ? 'checkbox' : 'radio'}
                  name="q{qi}-{interaction.id}"
                  checked={draft.states[qi]?.picks.includes(opt.label) ?? false}
                  onchange={() => pick(opt.label)}
                  onfocus={() => (pointed = oi)}
                  onblur={() => (pointed = -1)}
                />
                {#if oi < KEYED_OPTIONS}<span class="opt__key num" aria-hidden="true">{oi + 1}</span>{/if}
                <span class="opt__text"><span class="opt__label">{opt.label}</span>{#if opt.description}<span class="opt__desc" title={opt.description}>{opt.description}</span>{/if}</span>
              </label>
            {/each}
            <label class="other" data-role="opt">
              <span class="other__label">{current.secret ? 'Respuesta secreta' : 'Otra (opcional)'}</span>
              <input
                class="field other__input"
                type={current.secret ? 'password' : 'text'}
                name="other{qi}-{interaction.id}"
                autocomplete="off"
                spellcheck="false"
                placeholder={current.multi ? 'Añade algo más…' : 'Escribe tu propia respuesta…'}
                value={draft.states[qi]?.other ?? ''}
                oninput={(e) => write(e.currentTarget.value)}
              />
            </label>
          </div>
          {#if hasPreview}
            <pre class="qsheet__preview" aria-label="Vista previa de la opción">{preview || 'Pasa por una opción para ver su vista previa.'}</pre>
          {/if}
        </div>
      </fieldset>
    {:else}
      <dl class="qsheet__review" data-role="review" aria-label="Revisión de respuestas">
        {#each questions as q, i (i)}
          <div class="qsheet__review-row" data-done={answered(draft.states[i])}>
            <dt>{q.header || q.question}</dt>
            <dd>{shown(i)}</dd>
            <button class="btn btn--ghost" type="button" onclick={() => go(i)}>Cambiar</button>
          </div>
        {/each}
      </dl>
    {/if}
    </div>

    <div class="qform__actions" data-role="actions">
      <button class="btn btn--ghost qsheet__discard" type="button" disabled={busy} onclick={discard} data-tone={confirming ? 'danger' : undefined}>{confirming ? '¿Descartar respuestas? Confirmar' : 'Descartar'}</button>
      <p class="qform__hint" aria-live="polite">{hint}</p>
      {#if current}<span class="qform__keys" aria-hidden="true"><span class="kbd">1–{Math.min(current.options.length, KEYED_OPTIONS)}</span> eligen</span>{/if}
      {#if count > 1 && draft.step > 0}<button class="btn" type="button" disabled={busy} onclick={() => go(draft.step - 1)}>Anterior</button>{/if}
      {#if review && draft.step < count}
        <button class="btn" type="button" disabled={busy || !answered(draft.states[draft.step])} onclick={() => go(nextStep(draft.states, draft.step))}>Siguiente <span class="kbd">↵</span></button>
      {/if}
      <button class="btn btn--primary" type="submit" disabled={!complete || busy} aria-busy={busy}>{busy ? 'Enviando…' : 'Enviar respuestas'}</button>
    </div>
  </form>
{/if}

<style>
  @layer components {
    /* La hoja ocupa todo el dock (que en ChatView cubre la conversación): cabecera, tramos de progreso, cuerpo con scroll y acciones fijas abajo. */
    .qsheet { display: flex; flex-direction: column; min-height: 0; margin: 0 var(--space-3) var(--space-2); background: var(--surface-2); border: 1px solid var(--accent); border-radius: var(--pane-radius); box-shadow: var(--pane-shadow); overflow: hidden; }
    .qsheet--min { flex-direction: row; align-items: center; gap: var(--space-3); min-height: 0; padding: var(--space-2) var(--space-3); color: var(--accent-text); background: color-mix(in srgb, var(--accent) 10%, var(--surface-2)); }
    .qsheet__min-text { flex: 1; min-width: 0; overflow: hidden; color: var(--fg-muted); font-size: var(--fs-1); text-overflow: ellipsis; white-space: nowrap; }
    .qsheet__min-text strong { color: var(--fg); }
    .qsheet__head { flex: none; display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-4); color: var(--accent-text); }
    .qsheet__mark { display: grid; place-items: center; inline-size: 26px; block-size: 26px; border-radius: var(--btn-radius); color: var(--bg); background: var(--accent); }
    .qform__title { flex: 1; min-width: 0; font-size: var(--fs-2); font-weight: 700; color: var(--accent-text); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .qsheet__count { color: var(--fg-muted); font-size: var(--fs-1); }
    .qsheet__minimize { display: inline-flex; align-items: center; gap: 4px; font-size: var(--fs-1); }
    .qsheet__steps { flex: none; display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; gap: 6px; padding: 0 var(--space-4) var(--space-2); }
    .qsheet__step { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 8px 0 0; overflow: hidden; border: 0; border-top: 4px solid var(--line); color: var(--fg-muted); background: none; font-size: var(--fs-1); text-align: left; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
    .qsheet__step[data-done='true'] { color: var(--fg); border-top-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
    .qsheet__step[aria-current='step'] { color: var(--fg); font-weight: 700; border-top-color: var(--accent); }
    .qsheet__step-n { flex: none; display: grid; place-items: center; inline-size: 18px; block-size: 18px; border-radius: 50%; background: var(--surface-3, var(--line)); font-size: 10px; font-weight: 700; }
    .qsheet__step[data-done='true'] .qsheet__step-n { color: var(--bg); background: var(--ok); }
    .qsheet__step[aria-current='step'] .qsheet__step-n { color: var(--bg); background: var(--accent); }
    /* El scroll es solo un último recurso (ventanas muy bajas): las opciones van en rejilla para caber de un vistazo. */
    .qsheet__body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: var(--space-2) var(--space-4); border-top: 1px solid var(--line); }
    .q { min-width: 0; margin: 0; padding: 0; border: 0; }
    .q__legend { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px var(--space-2); padding: 0; margin-bottom: var(--space-2); }
    .q__text { font-size: var(--fs-4, 1.15rem); font-weight: 700; line-height: 1.3; color: var(--fg); }
    .q__help { font-size: var(--fs-1); color: var(--fg-muted); }
    .qsheet__grid { display: grid; gap: var(--space-3); }
    .q__opts { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: var(--space-2); align-content: start; }
    .opt { display: flex; gap: var(--space-3); align-items: flex-start; padding: var(--space-2) var(--space-3); border: 1px solid var(--line-strong, var(--line)); border-radius: var(--btn-radius); cursor: pointer; background: var(--surface-1); }
    .opt:hover { border-color: var(--accent); }
    .opt:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 1px var(--accent); }
    .opt:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
    /* El control nativo va al final de la tarjeta; el número (tecla) encabeza. */
    .opt input { order: 3; margin: 3px 0 0 auto; inline-size: 18px; block-size: 18px; accent-color: var(--accent); color-scheme: inherit; flex: none; }
    .opt__key { flex: none; display: grid; place-items: center; inline-size: 24px; block-size: 24px; border: 1px solid var(--line-strong, var(--line)); border-radius: 4px; color: var(--fg-muted); background: var(--surface-2); font-size: var(--fs-1); font-weight: 700; }
    .opt:has(input:checked) .opt__key { color: var(--bg); background: var(--accent); border-color: var(--accent); }
    .opt__text { display: grid; gap: 3px; min-width: 0; }
    .opt__label { font-size: var(--fs-2); font-weight: 700; }
    /* Descripciones a dos líneas como mucho (el texto completo queda en el título): todas las tarjetas miden lo mismo. */
    .opt__desc { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; font-size: var(--fs-1); color: var(--fg-muted); line-height: 1.4; }
    /* «Otra» es una celda más de la rejilla, con su campo dentro. */
    .other { display: grid; align-content: center; gap: 4px; padding: var(--space-2) var(--space-3); border: 1px dashed var(--line-strong, var(--line)); border-radius: var(--btn-radius); }
    .other__input { flex: 1; min-width: 0; }
    .other__label { flex: none; font-size: var(--fs-1); color: var(--fg-muted); }
    .qsheet__preview { display: none; margin: 0; padding: var(--space-3); overflow: auto; border: 1px solid var(--line-strong, var(--line)); border-radius: var(--btn-radius); color: var(--fg); background: var(--bg); font: var(--fs-1)/1.45 var(--font-mono); white-space: pre-wrap; }
    @container chat (min-width: 640px) {
      .qsheet__grid[data-preview='true'] { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
      .qsheet__preview { display: block; }
    }
    .qsheet__review { display: grid; gap: 4px; margin: var(--space-3) 0 0; }
    .qsheet__review-row { display: grid; grid-template-columns: minmax(0, 14ch) minmax(0, 1fr) auto; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); background: var(--surface-1); }
    .qsheet__review-row[data-done='false'] { border-color: var(--warn); }
    .qsheet__review-row dt { overflow: hidden; color: var(--fg-muted); font-size: var(--fs-1); text-overflow: ellipsis; white-space: nowrap; }
    .qsheet__review-row dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
    .qform__actions { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); padding: var(--space-2) var(--space-4); border-top: 1px solid var(--line); background: var(--surface-1); }
    .qform__actions [data-tone='danger'] { border-color: var(--danger); color: var(--danger); }
    .qform__hint { flex: 1 1 12ch; min-width: 0; font-size: var(--fs-1); color: var(--fg-muted); text-align: right; }
    .qform__keys { flex: none; font-size: var(--fs-1); color: var(--fg-muted); }
    /* Ventanas bajas: descripciones a una línea y pasos sin margen extra, para seguir sin scroll. */
    @media (max-height: 820px) {
      .opt__desc { -webkit-line-clamp: 1; line-clamp: 1; }
      .q__legend { margin-bottom: var(--space-1); }
      .qsheet__steps { padding-bottom: var(--space-1); }
    }
  }
</style>
