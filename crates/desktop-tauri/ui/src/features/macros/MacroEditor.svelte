<script lang="ts">
  import ArrowDown from 'phosphor-svelte/lib/ArrowDown';
  import ArrowUp from 'phosphor-svelte/lib/ArrowUp';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { connection } from '../../lib/stores/index.ts';
  import Dialog from '../shell/Dialog.svelte';
  import { dialogs } from '../shell/dialogs.svelte.ts';
  import { DEFAULT_MACROS } from './defaults.ts';
  import { MACRO_MODES, STEP_KINDS, type Macro, type MacroIssue, type MacroMode, type MacroStep, type StepKind } from './model.ts';
  import { macros } from './store.svelte.ts';
  import { builtinVars } from './vars.ts';

  /**
   * Gestor de macros: lista las del catálogo (predefinidas y propias) y edita una. Guardar una predefinida crea una
   * copia propia con el mismo id; «Restaurar» vuelve a la original. Los pasos de shell de una macro propia piden
   * confirmación al ejecutarse, y los destructivos siempre.
   */
  const MODE_LABEL: Record<MacroMode, string> = {
    composer: 'Dejar el prompt en el compositor',
    send: 'Enviar el prompt',
    form: 'Pedir datos y enviar el prompt',
    none: 'Solo ejecutar los pasos',
  };
  const STEP_LABEL: Record<StepKind, string> = { sesion: 'Sesión nueva', slash: '/comando', shell: 'Comando de terminal', mision: 'Misión' };

  let view = $state<'list' | 'edit'>('list');
  let draft = $state<Macro>(blank());
  let issues = $state.raw<MacroIssue[]>([]);
  /** Id de la macro cuyo borrado espera una segunda pulsación. */
  let removing = $state<string | null>(null);

  /** Macro vacía para «Nueva macro». */
  function blank(): Macro {
    return { id: `propia-${crypto.randomUUID().slice(0, 8)}`, name: '', description: '', mode: 'composer', prompt: '', fields: [], steps: [], origin: 'custom' };
  }

  /** Paso nuevo del tipo pedido, con valores iniciales vacíos. */
  function blankStep(kind: StepKind): MacroStep {
    switch (kind) {
      case 'sesion': return { kind };
      case 'slash': return { kind, command: '', arg: '' };
      case 'shell': return { kind, command: '', destructive: false };
      case 'mision': return { kind, team: '', objective: '', destructive: false };
    }
  }

  function edit(macro: Macro | null): void {
    draft = macro ? structuredClone($state.snapshot(macro)) : blank();
    issues = [];
    removing = null;
    view = 'edit';
  }

  function save(): void {
    issues = macros.save($state.snapshot(draft) as Macro);
    if (issues.length === 0) view = 'list';
  }

  /** Borra una propia o restaura una predefinida editada, pidiendo una segunda pulsación. */
  function remove(id: string): void {
    if (removing !== id) {
      removing = id;
      return;
    }
    macros.remove(id);
    removing = null;
  }

  function addStep(kind: StepKind): void {
    draft.steps.push(blankStep(kind));
  }

  function changeKind(at: number, kind: StepKind): void {
    draft.steps[at] = blankStep(kind);
  }

  function moveStep(at: number, by: -1 | 1): void {
    const to = at + by;
    if (to < 0 || to >= draft.steps.length) return;
    const [step] = draft.steps.splice(at, 1);
    draft.steps.splice(to, 0, step);
  }

  function addField(): void {
    draft.fields.push({ name: '', label: '', required: true });
  }

  const isDefault = (id: string): boolean => DEFAULT_MACROS.some((m) => m.id === id);
  const origin = (m: Macro): string => (!isDefault(m.id) ? 'Propia' : macros.isEdited(m.id) ? 'Editada' : 'Predefinida');
</script>

{#if view === 'list'}
  <Dialog title="Macros" subtitle="Recetas con nombre: pasos y un mensaje" width={680} onclose={() => dialogs.close()} focus="#macro-new">
    <ul class="me__list" aria-label="Macros">
      {#each macros.list as macro (macro.id)}
        <li class="me__row">
          <div class="me__info">
            <span class="me__name">{macro.name} <span class="me__origin">{origin(macro)}</span></span>
            {#if macro.description}<span class="me__desc">{macro.description}</span>{/if}
          </div>
          <div class="me__actions">
            <button class="btn" type="button" onclick={() => edit(macro)} aria-label="Editar {macro.name}">Editar</button>
            {#if macros.isEdited(macro.id)}
              <button class="btn" class:btn--danger={removing === macro.id} type="button" onclick={() => remove(macro.id)} aria-label="{isDefault(macro.id) ? 'Restaurar' : 'Eliminar'} {macro.name}">
                {removing === macro.id ? 'Confirmar' : isDefault(macro.id) ? 'Restaurar' : 'Eliminar'}
              </button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
    {#snippet footer()}
      <button class="btn" type="button" onclick={() => dialogs.close()}>Cerrar</button>
      <button id="macro-new" class="btn btn--primary" type="button" onclick={() => edit(null)}>Nueva macro</button>
    {/snippet}
  </Dialog>
{:else}
  <Dialog title={macros.get(draft.id) ? `Editar «${macros.get(draft.id)?.name}»` : 'Nueva macro'} subtitle="Variables: {builtinVars().map((v) => `{${v}}`).join(' ')}" width={760} onclose={() => (view = 'list')} focus="#macro-name">
    <form class="me__form" onsubmit={(e) => { e.preventDefault(); save(); }}>
      <label class="me__field">
        <span class="me__label">Nombre</span>
        <input id="macro-name" class="field" bind:value={draft.name} maxlength="80" autocomplete="off" />
      </label>
      <label class="me__field">
        <span class="me__label">Descripción</span>
        <input id="macro-desc" class="field" bind:value={draft.description} maxlength="200" autocomplete="off" />
      </label>
      <label class="me__field">
        <span class="me__label">Al terminar los pasos</span>
        <select id="macro-mode" class="field" bind:value={draft.mode}>
          {#each MACRO_MODES as mode (mode)}<option value={mode}>{MODE_LABEL[mode]}</option>{/each}
        </select>
      </label>
      {#if draft.mode !== 'none'}
        <label class="me__field">
          <span class="me__label">Prompt</span>
          <textarea id="macro-prompt" class="field me__prompt" rows="5" bind:value={draft.prompt} spellcheck="false"></textarea>
        </label>
      {/if}
      {#if draft.mode === 'form'}
        <fieldset class="me__group">
          <legend class="me__label">Datos que se piden (se usan como {'{nombre}'})</legend>
          {#each draft.fields as field, i (i)}
            <div class="me__line">
              <input class="field" aria-label="Nombre del dato {i + 1}" placeholder="nombre" bind:value={field.name} autocomplete="off" />
              <input class="field" aria-label="Etiqueta del dato {i + 1}" placeholder="etiqueta" bind:value={field.label} autocomplete="off" />
              <label class="me__check"><input type="checkbox" bind:checked={field.required} />Obligatorio</label>
              <button class="btn btn--icon" type="button" aria-label="Quitar el dato {i + 1}" onclick={() => draft.fields.splice(i, 1)}><Trash size={14} aria-hidden="true" /></button>
            </div>
          {/each}
          <button class="btn me__add" type="button" onclick={addField}>Añadir dato</button>
        </fieldset>
      {/if}
      <fieldset class="me__group">
        <legend class="me__label">Pasos (se ejecutan en orden)</legend>
        {#each draft.steps as step, i (i)}
          <div class="me__step">
            <div class="me__line">
              <select class="field" aria-label="Tipo del paso {i + 1}" value={step.kind} onchange={(e) => changeKind(i, e.currentTarget.value as StepKind)}>
                {#each STEP_KINDS as kind (kind)}<option value={kind}>{STEP_LABEL[kind]}</option>{/each}
              </select>
              <button class="btn btn--icon" type="button" aria-label="Subir el paso {i + 1}" disabled={i === 0} onclick={() => moveStep(i, -1)}><ArrowUp size={14} aria-hidden="true" /></button>
              <button class="btn btn--icon" type="button" aria-label="Bajar el paso {i + 1}" disabled={i === draft.steps.length - 1} onclick={() => moveStep(i, 1)}><ArrowDown size={14} aria-hidden="true" /></button>
              <button class="btn btn--icon" type="button" aria-label="Quitar el paso {i + 1}" onclick={() => draft.steps.splice(i, 1)}><Trash size={14} aria-hidden="true" /></button>
            </div>
            {#if step.kind === 'sesion'}
              <div class="me__line">
                <select class="field" aria-label="Agente del paso {i + 1}" value={step.agent ?? ''} onchange={(e) => { const v = e.currentTarget.value; step.agent = v === '' ? undefined : (v as 'claude' | 'codex' | 'cursor'); }}>
                  <option value="">Agente de la sesión activa</option>
                  <option value="claude">Claude</option><option value="codex">Codex</option>{#if connection.cursorAvailable}<option value="cursor">Cursor</option>{/if}
                </select>
                <input class="field" aria-label="Esfuerzo del paso {i + 1}" placeholder="esfuerzo (opcional)" bind:value={step.effort} autocomplete="off" />
                <label class="me__check"><input type="checkbox" bind:checked={step.planPrompt} />Pedir plan antes de actuar</label>
              </div>
            {:else if step.kind === 'slash'}
              <div class="me__line">
                <input class="field" aria-label="Comando del paso {i + 1}" placeholder="comando sin /" bind:value={step.command} autocomplete="off" />
                <input class="field" aria-label="Argumento del paso {i + 1}" placeholder="argumento (opcional)" bind:value={step.arg} autocomplete="off" />
              </div>
            {:else if step.kind === 'shell'}
              <input class="field me__mono" aria-label="Comando del paso {i + 1}" placeholder="git status --short" bind:value={step.command} autocomplete="off" spellcheck="false" />
              <label class="me__check"><input type="checkbox" bind:checked={step.destructive} />Destructivo (borra o reescribe trabajo)</label>
              <p class="me__hint">Un paso de terminal de una macro propia siempre pide confirmación antes de ejecutarse.</p>
            {:else}
              <div class="me__line">
                <input class="field" aria-label="Equipo del paso {i + 1}" placeholder="equipo" bind:value={step.team} autocomplete="off" />
                <input class="field" aria-label="Objetivo del paso {i + 1}" placeholder="objetivo" bind:value={step.objective} autocomplete="off" />
              </div>
              <label class="me__check"><input type="checkbox" bind:checked={step.destructive} />Destructivo</label>
            {/if}
          </div>
        {/each}
        <div class="me__line">
          {#each STEP_KINDS as kind (kind)}
            <button class="btn me__add" type="button" onclick={() => addStep(kind)}>Añadir {STEP_LABEL[kind].toLowerCase()}</button>
          {/each}
        </div>
      </fieldset>
      {#if issues.length > 0}
        <ul class="me__issues" role="alert" aria-label="Problemas de la macro">
          {#each issues as issue (issue.path + issue.message)}<li>{issue.message}</li>{/each}
        </ul>
      {/if}
      <button class="sr-only" type="submit" tabindex="-1">Guardar</button>
    </form>
    {#snippet footer()}
      <button class="btn" type="button" onclick={() => (view = 'list')}>Volver</button>
      <button class="btn btn--primary" type="button" onclick={save}>Guardar macro</button>
    {/snippet}
  </Dialog>
{/if}

<style>
  @layer components {
    .me__list { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--space-2); }
    .me__row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); }
    .me__info { min-width: 0; display: grid; gap: 2px; }
    .me__name { font-size: var(--fs-2); font-weight: 600; }
    .me__origin { font-size: var(--fs-1); font-weight: 400; color: var(--fg-muted); }
    .me__desc { font-size: var(--fs-1); color: var(--fg-muted); }
    .me__actions { flex: none; display: flex; gap: var(--space-1); }
    .me__form { display: grid; gap: var(--space-3); }
    .me__field { display: grid; gap: 4px; }
    .me__label { font-size: var(--fs-1); font-weight: 600; color: var(--fg-muted); text-transform: var(--label-transform); letter-spacing: var(--label-tracking); }
    .me__prompt, .me__mono { font-family: var(--font-mono); font-size: var(--fs-1); }
    .me__group { display: grid; gap: var(--space-2); margin: 0; padding: var(--space-2) var(--space-3); border: 1px solid var(--line); border-radius: var(--btn-radius); min-width: 0; }
    .me__step { display: grid; gap: var(--space-2); padding: var(--space-2); border: 1px solid var(--line); border-radius: var(--btn-radius); }
    .me__line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
    .me__line > .field { flex: 1 1 140px; min-width: 0; }
    .me__check { display: inline-flex; align-items: center; gap: var(--space-1); font-size: var(--fs-1); }
    .me__add { font-size: var(--fs-1); }
    .me__hint { margin: 0; font-size: var(--fs-1); color: var(--fg-muted); }
    .me__issues { margin: 0; padding: var(--space-2) var(--space-3) var(--space-2) var(--space-5); font-size: var(--fs-2); color: var(--danger); border: 1px solid var(--danger); border-radius: var(--btn-radius); }
  }
</style>
