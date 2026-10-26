<script lang="ts">
  import Question from 'phosphor-svelte/lib/Question';
  import type { Interaction, QuestionPayload } from '../../lib/types.ts';

  interface Props { interaction: Interaction; pending: number; onresolve: (id: string, answers: Record<string, string[]>) => void }
  let { interaction, pending, onresolve }: Props = $props();

  const form = $derived(interaction.payload as QuestionPayload);
  /** Respuestas por pregunta: etiquetas elegidas. */
  let picked = $state<Record<number, string[]>>({});
  const complete = $derived(form.questions.every((_, i) => (picked[i]?.length ?? 0) > 0));

  function toggle(q: number, label: string, multi: boolean): void {
    const current = picked[q] ?? [];
    if (!multi) picked[q] = [label];
    else picked[q] = current.includes(label) ? current.filter((l) => l !== label) : [...current, label];
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    if (!complete) return;
    onresolve(interaction.id, Object.fromEntries(form.questions.map((q, i) => [q.header, picked[i] ?? []])));
  }
</script>

<form class="qform pop" onsubmit={submit} aria-labelledby="qform-{interaction.id}" data-kind="question">
  <header class="qform__head">
    <Question size={18} weight="fill" aria-hidden="true" />
    <h3 id="qform-{interaction.id}" class="qform__title">El agente necesita una decisión</h3>
    {#if pending > 1}<span class="chip" data-tone="warn">{pending - 1} más en espera</span>{/if}
  </header>
  <div class="qform__body">
    {#each form.questions as q, qi}
      <fieldset class="q">
        <legend class="q__legend"><span class="chip" data-tone="accent">{q.header}</span> {q.question}</legend>
        <div class="q__opts">
          {#each q.options as opt}
            <label class="opt hv">
              <input
                type={q.multiSelect ? 'checkbox' : 'radio'}
                name="q{qi}-{interaction.id}"
                checked={picked[qi]?.includes(opt.label) ?? false}
                onchange={() => toggle(qi, opt.label, q.multiSelect)}
              />
              <span class="opt__text"><span class="opt__label">{opt.label}</span><span class="opt__desc">{opt.description}</span></span>
            </label>
          {/each}
        </div>
      </fieldset>
    {/each}
  </div>
  <div class="qform__actions">
    <button class="btn btn--primary" type="submit" disabled={!complete}>Enviar respuestas</button>
    <p class="qform__hint" aria-live="polite">{complete ? 'Listo para enviar.' : 'Elige una opción en cada pregunta.'}</p>
  </div>
</form>

<style>
  @layer components {
    .qform { margin: 0 var(--space-4) var(--space-3); padding: var(--space-3) var(--space-4); background: var(--surface-2); border: 1px solid var(--line-strong); border-radius: var(--pane-radius); box-shadow: var(--pane-shadow); display: flex; flex-direction: column; max-height: min(46vh, 420px); overflow: hidden; }
    .qform__head { display: flex; align-items: center; gap: var(--space-2); color: var(--info); }
    .qform__title { flex: 1; font-size: var(--fs-3); color: var(--fg); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .qform__head { flex: none; }
    .qform__body { display: grid; gap: var(--space-3); margin-top: var(--space-3); overflow-y: auto; min-height: 0; padding-right: var(--space-1); }
    .q { border: 0; padding: 0; min-width: 0; }
    .q__legend { padding: 0; margin-bottom: var(--space-2); font-size: var(--fs-2); font-weight: 600; }
    .q__legend .chip { margin-right: 4px; }
    .q__opts { display: grid; gap: 4px; }
    .opt { display: flex; gap: var(--space-2); align-items: flex-start; padding: 6px var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); cursor: pointer; background: var(--surface-1); }
    .opt:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
    .opt input { margin-top: 3px; accent-color: var(--accent); color-scheme: inherit; flex: none; }
    .opt__text { display: grid; gap: 1px; min-width: 0; }
    .opt__label { font-size: var(--fs-2); font-weight: 600; }
    .opt__desc { font-size: var(--fs-1); color: var(--fg-muted); }
    .qform__actions { flex: none; display: flex; align-items: center; gap: var(--space-3); margin-top: var(--space-3); }
    .qform__hint { font-size: var(--fs-1); color: var(--fg-muted); }
  }
</style>
