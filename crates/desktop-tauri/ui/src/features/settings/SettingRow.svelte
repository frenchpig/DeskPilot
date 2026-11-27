<script lang="ts">
  import ArrowCounterClockwise from 'phosphor-svelte/lib/ArrowCounterClockwise';
  import { applyLabel, splitSet, type SettingField } from './catalog.ts';
  import type { ConfigEditor } from './config-editor.svelte.ts';

  interface Props {
    field: SettingField;
    editor: ConfigEditor;
    /** Muestra la sección delante del nombre (en los resultados de búsqueda). */
    showSection?: boolean;
    onsave: (id: string) => void;
    onreset: (id: string) => void;
  }

  let { field, editor, showSection = false, onsave, onreset }: Props = $props();

  const value = $derived(editor.valueOf(field.id));
  const dirty = $derived(editor.isDirty(field.id));
  const error = $derived(editor.errors[field.id] ?? null);
  const busy = $derived(editor.saving === field.id);
  const inputId = $derived(`opt-${field.id.replace(/\W/g, '-')}`);
  const helpId = $derived(`${inputId}-help`);
  const errorId = $derived(`${inputId}-error`);
  const selected = $derived(splitSet(value));
  const describedBy = $derived(`${helpId}${error ? ` ${errorId}` : ''}`);
  const isBool = $derived(field.kind === 'bool');
  const boolOn = $derived(['true', 'sí', 'si', 'on'].includes(value.trim()));

  function toggleChoice(choice: string, on: boolean): void {
    const next = on ? [...selected, choice] : selected.filter((c) => c !== choice);
    editor.setDraft(field.id, field.choices.filter((c) => next.includes(c)).join(', '));
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && dirty && !busy) {
      e.preventDefault();
      onsave(field.id);
    } else if (e.key === 'Escape' && dirty) {
      editor.discard(field.id);
    }
  }
</script>

<div class="row" data-role="setting" data-dirty={dirty} data-field={field.id}>
  <div class="row__text">
    <label class="row__name" for={inputId}>
      {#if showSection}<span class="row__section">{field.section}.</span>{/if}{field.key}
    </label>
    <p class="row__help" id={helpId}>{field.help || 'Sin descripción.'}</p>
    <p class="row__chips" data-role="chips">
      {#if field.modified}<span class="chip" data-role="chip" data-tone="accent">Modificada</span>{/if}
      {#if dirty}<span class="chip" data-role="chip" data-tone="warn">Sin guardar</span>{/if}
      <span class="chip" data-role="chip" data-tone={field.apply === 'live' ? 'ok' : 'info'}>{applyLabel(field.apply)}</span>
    </p>
  </div>
  <div class="row__edit">
    {#if isBool}
      <label class="switch">
        <input id={inputId} class="sr-only" type="checkbox" role="switch" checked={boolOn} aria-describedby={describedBy} onchange={(e) => editor.setDraft(field.id, e.currentTarget.checked ? 'true' : 'false')} {onkeydown} />
        <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
        <span class="switch__text">{boolOn ? 'Sí' : 'No'}</span>
      </label>
    {:else if field.kind === 'choice'}
      <select id={inputId} class="field" {value} aria-describedby={describedBy} aria-invalid={error ? 'true' : undefined} onchange={(e) => editor.setDraft(field.id, e.currentTarget.value)} {onkeydown}>
        {#if !field.choices.includes(value)}<option {value}>{value || '(vacío)'}</option>{/if}
        {#each field.choices as choice}<option value={choice}>{choice}</option>{/each}
      </select>
    {:else if field.kind === 'set'}
      <fieldset class="set" id={inputId} aria-describedby={describedBy}>
        <legend class="sr-only">{field.key}</legend>
        {#each field.choices as choice}
          <label class="set__item"><input type="checkbox" checked={selected.includes(choice)} onchange={(e) => toggleChoice(choice, e.currentTarget.checked)} />{choice}</label>
        {/each}
      </fieldset>
    {:else}
      <input id={inputId} class="field" type="text" {value} autocomplete="off" spellcheck="false" inputmode={field.kind === 'integer' || field.kind === 'float' ? 'decimal' : undefined} aria-describedby={describedBy} aria-invalid={error ? 'true' : undefined} oninput={(e) => editor.setDraft(field.id, e.currentTarget.value)} {onkeydown} />
    {/if}
    {#if error}<p class="row__error" id={errorId} role="alert">{error}</p>{/if}
    <div class="row__actions">
      {#if dirty}
        <button class="btn btn--primary" type="button" disabled={busy} aria-busy={busy} onclick={() => onsave(field.id)}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button class="btn" type="button" disabled={busy} onclick={() => editor.discard(field.id)}>Descartar</button>
      {/if}
      {#if field.modified && !dirty}
        <button class="btn" type="button" disabled={busy} aria-busy={busy} aria-label="Restaurar {field.id} a su valor por defecto" onclick={() => onreset(field.id)}><ArrowCounterClockwise size={14} aria-hidden="true" />{busy ? 'Restaurando…' : 'Restaurar'}</button>
      {/if}
    </div>
  </div>
</div>

<style>
  @layer components {
    .row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) minmax(220px, 300px); gap: var(--space-5); padding: var(--space-4) var(--space-3); border-top: 1px solid var(--line); }
    /* «Sin guardar» se marca con un velo cálido (y el chip), sin mover el texto. */
    .row[data-dirty='true'] { background: color-mix(in srgb, var(--warn) 7%, transparent); }
    .row__text { display: grid; gap: var(--space-1); align-content: start; min-width: 0; }
    .row__name { font-family: var(--font-mono); font-size: var(--fs-2); font-weight: 600; overflow-wrap: anywhere; }
    .row__section { color: var(--fg-subtle); font-weight: 400; }
    .row__help { font-size: var(--fs-2); color: var(--fg-muted); max-width: 62ch; }
    .row__chips { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-1); }
    .row__edit { display: grid; gap: var(--space-2); align-content: start; min-width: 0; }
    .row__actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .row__error { font-size: var(--fs-2); color: var(--danger); }
    select.field { appearance: none; background-image: linear-gradient(45deg, transparent 50%, var(--fg-muted) 50%), linear-gradient(135deg, var(--fg-muted) 50%, transparent 50%); background-position: calc(100% - 16px) 55%, calc(100% - 11px) 55%; background-size: 5px 5px; background-repeat: no-repeat; padding-right: var(--space-5); }
    .field[aria-invalid='true'] { border-color: var(--danger); }
    .set { display: flex; flex-wrap: wrap; gap: var(--space-2); border: 0; padding: 0; min-width: 0; }
    .set__item { display: inline-flex; align-items: center; gap: 6px; padding: 4px var(--space-2); font-size: var(--fs-2); border: 1px solid var(--line); border-radius: var(--btn-radius); background: var(--surface-1); cursor: pointer; }
    .set__item:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
    .set__item:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
    .switch { display: inline-flex; align-items: center; gap: var(--space-3); cursor: pointer; width: fit-content; }
    .switch__track { position: relative; width: 38px; height: 20px; flex: none; border: 1px solid var(--line-strong); border-radius: var(--chip-radius); background: var(--surface-2); }
    .switch__thumb { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: inherit; background: var(--fg-muted); transition: transform var(--dur-fast) var(--ease-out); }
    .switch:has(input:checked) .switch__track { border-color: var(--accent); background: var(--accent-soft); }
    .switch:has(input:checked) .switch__thumb { transform: translateX(18px); background: var(--accent); }
    .switch:has(input:focus-visible) .switch__track { outline: 2px solid var(--focus); outline-offset: 2px; }
    .switch__text { font-size: var(--fs-2); font-weight: 600; }
    @media (max-width: 960px) { .row { grid-template-columns: minmax(0, 1fr); gap: var(--space-3); } }
  }
</style>
