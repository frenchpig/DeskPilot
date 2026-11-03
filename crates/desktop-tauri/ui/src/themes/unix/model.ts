/**
 * Lectura del estado que dibuja el paisaje FSN. La piel no conoce los stores: lo saca del DOM que la interfaz ya publica
 * (`html[data-mood|data-subagents]`, el árbol de proyectos y sesiones, las pestañas).
 */
import type { FsnSession } from './layout.ts';

/** Ánimos de la raíz que el paisaje distingue; cualquier otro valor se trata como `idle`. */
const MOODS = new Set(['idle', 'running', 'waiting', 'ok', 'error', 'killed']);
/** Estados de sesión con altura y color propios en el paisaje; otro valor se trata como `idle`. */
const STATUSES = new Set(['idle', 'busy', 'waiting', 'ended', 'interrupted', 'starting']);
const PROJECT_PREFIX = /^Proyecto /;

/** Estado completo que consume el paisaje. */
export interface FsnModel {
  sessions: FsnSession[];
  mood: string;
  subs: number;
}

/**
 * Entero no negativo de un texto como «×3» o «3».
 *
 * @param text texto con dígitos, o `null`.
 * @returns el número, o 0 si no hay dígitos.
 */
export function countOf(text: string | null | undefined): number {
  const n = Number.parseInt((text ?? '').replace(/\D/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Ánimo de la raíz, restringido a los conocidos.
 *
 * @param root elemento raíz con `data-mood`.
 * @returns el ánimo; `idle` si falta o es desconocido.
 */
export function moodOf(root: HTMLElement): string {
  const mood = root.dataset.mood ?? 'idle';
  return MOODS.has(mood) ? mood : 'idle';
}

/**
 * Etiqueta de la sesión activa a partir de las pestañas (activa en el chat o atenuada en otra vista).
 *
 * @param doc documento donde buscar.
 * @returns el texto de su etiqueta, o `null` si no hay ninguna.
 */
function activeLabel(doc: Document): string | null {
  const tab = doc.querySelector('.tab[data-active="true"] .tab__label, .tab[data-dim="true"] .tab__label');
  return tab?.textContent ?? null;
}

/**
 * Lee las sesiones del árbol: proyecto, estado, activa y subagentes de cada una.
 *
 * @param doc documento donde buscar.
 * @returns las sesiones en el orden del árbol; vacío si el árbol no está montado.
 */
export function readSessions(doc: Document): FsnSession[] {
  const activeByTab = activeLabel(doc);
  const root = doc.documentElement;
  const rootSubs = countOf(root.dataset.subagents);
  const out: FsnSession[] = [];
  let tabMatched = false;
  doc.querySelectorAll('.tree__scroll .proj').forEach((proj, pi) => {
    const project = (proj.getAttribute('aria-label') ?? '').replace(PROJECT_PREFIX, '');
    proj.querySelectorAll('.sess-item .sess').forEach((btn, si) => {
      const label = btn.querySelector('.sess__label')?.textContent ?? '';
      const rawStatus = btn.querySelector<HTMLElement>('.status')?.dataset.s ?? 'idle';
      let active = btn.getAttribute('aria-current') === 'true';
      if (!active && !tabMatched && activeByTab !== null && label === activeByTab) active = true;
      if (active) tabMatched = true;
      const subs = active ? rootSubs : countOf(btn.querySelector('.status__agents')?.textContent);
      out.push({ id: `${pi}.${si}/${project}/${label}`, project, label, status: STATUSES.has(rawStatus) ? rawStatus : 'idle', active, subs });
    });
  });
  return out;
}

/**
 * Lee todo lo que necesita el paisaje.
 *
 * @param doc documento donde buscar.
 * @returns sesiones, ánimo y subagentes de la sesión activa.
 */
export function readModel(doc: Document): FsnModel {
  return { sessions: readSessions(doc), mood: moodOf(doc.documentElement), subs: countOf(doc.documentElement.dataset.subagents) };
}

/**
 * Huella del modelo para detectar cambios sin repintar.
 *
 * @param m modelo leído.
 * @returns una cadena igual si y solo si no cambió nada que se dibuje.
 */
export function signatureOf(m: FsnModel): string {
  return `${m.mood}|${m.subs}|${m.sessions.map((s) => `${s.id}:${s.status}:${s.active ? 1 : 0}:${s.subs}`).join(',')}`;
}
