/**
 * Lanzador de análisis: catálogo de modos, lentes y frentes, y construcción del comando que se envía a
 * Claude (`/equipo-mejoras …` o `/auditoria-suite …`). Sin dependencias de UI para poder probarlo aislado.
 */

export type AnalysisKind = 'mejoras' | 'auditoria';
export type ImproveMode = 'general' | 'funcional';
export type AuditTarget = 'proyecto' | 'sistema';

export interface Choice<T extends string = string> {
  id: T;
  name: string;
  description: string;
}

export interface AnalysisForm {
  kind: AnalysisKind;
  mode: ImproveMode;
  target: AuditTarget;
  /** Auditoría rápida: verificación más un solo analista de código y seguridad. */
  quick: boolean;
  lenses: string[];
  fronts: string[];
  /** Qué se quiere mejorar, en texto libre. */
  goal: string;
  /** Carpeta (relativa o absoluta dentro del proyecto) o nombre de módulo. Vacío = proyecto entero. */
  scope: string;
  exhaustive: boolean;
}

export type BuildResult = { ok: true; command: string } | { ok: false; error: string };

export const MAX_GOAL_CHARS = 400;
export const MAX_LENSES = 5;

export const KINDS: readonly Choice<AnalysisKind>[] = [
  { id: 'mejoras', name: 'Mejoras', description: 'Propone mejoras concretas de una parte del código, priorizadas por impacto y esfuerzo. No cambia nada.' },
  { id: 'auditoria', name: 'Auditoría', description: 'Revisa riesgos del repo o del sistema completo: seguridad, producción, configuración de agentes. Informe en reviews/.' },
];

export const IMPROVE_MODES: readonly Choice<ImproveMode>[] = [
  { id: 'general', name: 'General', description: 'Varios analistas, cada uno con un enfoque distinto (diseño, bugs, estructura, rendimiento, seguridad).' },
  { id: 'funcional', name: 'Funcional', description: 'Solo lo que el usuario puede hacer: flujos rotos, capacidades que faltan y fricción. Necesita un módulo.' },
];

export const AUDIT_TARGETS: readonly Choice<AuditTarget>[] = [
  { id: 'proyecto', name: 'Proyecto', description: 'Solo el repo elegido (o la carpeta indicada).' },
  { id: 'sistema', name: 'Sistema', description: 'DeskPilot, su servicio y estado, y la configuración de agentes (~/.claude).' },
];

export const LENSES: readonly Choice[] = [
  { id: 'visual-ux', name: 'Visual / UX', description: 'Jerarquía, estados vacío/error/carga, consistencia con los tokens, copy.' },
  { id: 'funcional', name: 'Funcional', description: 'Bugs, casos borde, validaciones y flujos incompletos.' },
  { id: 'estructural', name: 'Estructural', description: 'Duplicación, acoplamiento, responsabilidades mezcladas, deuda técnica.' },
  { id: 'rendimiento', name: 'Rendimiento', description: 'Consultas redundantes, renders de más, I/O bloqueante, tamaño de bundle.' },
  { id: 'seguridad-calidad', name: 'Seguridad y calidad', description: 'Entradas, permisos, secretos, manejo de errores y tests en rutas críticas.' },
  { id: 'accesibilidad', name: 'Accesibilidad', description: 'Teclado, ARIA, foco, contraste y lectores de pantalla.' },
  { id: 'dx', name: 'Experiencia de desarrollo', description: 'Documentación, scripts, onboarding y claridad de instrucciones.' },
  { id: 'datos', name: 'Datos', description: 'Modelo, migraciones, índices e integridad.' },
  { id: 'observabilidad', name: 'Observabilidad', description: 'Logs útiles, métricas y trazabilidad de fallos.' },
  { id: 'seo-metadata', name: 'SEO y metadatos', description: 'Títulos, meta, Open Graph y datos estructurados de sitios web.' },
];

export const DEFAULT_LENSES: readonly string[] = ['visual-ux', 'funcional', 'estructural', 'rendimiento', 'seguridad-calidad'];

export const FRONTS: readonly Choice[] = [
  { id: 'verificacion', name: 'Verificación', description: 'Build, tipos, lint y tests del proyecto.' },
  { id: 'codigo-seguridad', name: 'Código y seguridad', description: 'Vulnerabilidades explotables y calidad del código.' },
  { id: 'produccion', name: 'Producción', description: 'Qué se rompe al publicar o distribuir.' },
  { id: 'ui-funcional', name: 'UI funcional', description: 'Cada botón trazado hasta su estado final.' },
  { id: 'config-agentes', name: 'Configuración de agentes', description: 'Skills, hooks, permisos y consumo de contexto.' },
  { id: 'agentes-misiones', name: 'Agentes y misiones', description: 'Orquestador, bucles y puente a los CLIs.' },
];

/** Formulario inicial: mejoras generales del proyecto entero con las 5 lentes por defecto. */
export function defaultForm(): AnalysisForm {
  return {
    kind: 'mejoras', mode: 'general', target: 'proyecto', quick: false,
    lenses: [...DEFAULT_LENSES], fronts: FRONTS.map((f) => f.id),
    goal: '', scope: '', exhaustive: false,
  };
}

/** Ids elegidos que existen en el catálogo, sin duplicados y en el orden del catálogo. */
function pick(catalog: readonly Choice[], chosen: readonly string[]): string[] {
  const set = new Set(chosen);
  return catalog.filter((c) => set.has(c.id)).map((c) => c.id);
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

/**
 * Normaliza el alcance a algo que la skill acepte: ruta relativa al proyecto o nombre de módulo.
 *
 * @param raw texto escrito por la persona.
 * @param project ruta absoluta del proyecto.
 * @returns `{ok, value}` con el alcance ('' = proyecto entero) o el error para mostrar.
 */
export function normalizeScope(raw: string, project: string): { ok: true; value: string } | { ok: false; error: string } {
  let scope = raw.trim();
  if (/["'`\n\\$=]/.test(scope)) return { ok: false, error: 'El alcance no puede llevar comillas, barras invertidas, $ ni =.' };
  if (scope.startsWith('/')) {
    const root = project.replace(/\/+$/, '');
    if (scope.replace(/\/+$/, '') === root) return { ok: true, value: '' };
    if (!scope.startsWith(`${root}/`)) return { ok: false, error: 'El alcance debe estar dentro del proyecto.' };
    scope = scope.slice(root.length + 1);
  }
  scope = scope.replace(/\/+$/, '');
  if (scope.split('/').some((part) => part === '..')) return { ok: false, error: 'El alcance no puede salir del proyecto (..).' };
  return { ok: true, value: scope === '.' ? '' : scope };
}

/** El objetivo en una línea, sin comillas dobles ni barras invertidas (romperían `objetivo="…"`). */
function cleanGoal(raw: string): string {
  return raw.replace(/\s+/g, ' ').replace(/"/g, "'").replace(/\\/g, '/').trim();
}

/** Las rutas simples van tal cual; lo demás, entre comillas para que la skill no lo tome por opción. */
function quote(scope: string): string {
  return /^[\p{L}\p{N}_./-]+$/u.test(scope) ? scope : `"${scope}"`;
}

/** Palabras que auditoria-suite interpreta como argumentos: no pueden usarse como alcance. */
const AUDIT_WORDS = new Set(['sistema', 'proyecto', 'rápida', 'rapida']);

/**
 * Construye el comando que se enviará a Claude a partir del formulario.
 *
 * @param form elecciones de la persona.
 * @param project ruta absoluta del proyecto donde se abrirá la sesión.
 * @returns el comando, o el primer error de validación en lenguaje llano.
 */
export function buildCommand(form: AnalysisForm, project: string): BuildResult {
  // Con la auditoría del sistema el campo está oculto: lo escrito antes no cuenta.
  const usesScope = form.kind === 'mejoras' || form.target === 'proyecto';
  const scope = usesScope ? normalizeScope(form.scope, project) : ({ ok: true, value: '' } as const);
  if (!scope.ok) return scope;
  const goal = cleanGoal(form.goal);
  if (goal.length > MAX_GOAL_CHARS) return { ok: false, error: `El objetivo no puede pasar de ${MAX_GOAL_CHARS} caracteres.` };
  const parts = form.kind === 'mejoras' ? improveParts(form, scope.value) : auditParts(form, scope.value);
  if (!parts.ok) return parts;
  // En auditoria-suite «objetivo» ya es sistema|proyecto: el texto libre se llama `foco`.
  if (goal) parts.value.push(`${form.kind === 'mejoras' ? 'objetivo' : 'foco'}="${goal}"`);
  return { ok: true, command: parts.value.join(' ') };
}

function improveParts(form: AnalysisForm, scope: string): { ok: true; value: string[] } | { ok: false; error: string } {
  if (form.mode === 'funcional') {
    if (!scope) return { ok: false, error: 'El modo funcional necesita un módulo o carpeta.' };
    const out = ['/equipo-mejoras', quote(scope), 'modo=funcional'];
    if (form.exhaustive) out.push('exhaustivo=sí');
    return { ok: true, value: out };
  }
  const lenses = pick(LENSES, form.lenses);
  if (lenses.length === 0) return { ok: false, error: 'Marca al menos un enfoque.' };
  if (lenses.length > MAX_LENSES) return { ok: false, error: `Marca como máximo ${MAX_LENSES} enfoques.` };
  const out = ['/equipo-mejoras', scope ? quote(scope) : '.'];
  if (!sameSet(lenses, DEFAULT_LENSES)) out.push(`lentes=${lenses.join(',')}`);
  if (form.exhaustive) out.push('exhaustivo=sí');
  return { ok: true, value: out };
}

function auditParts(form: AnalysisForm, scope: string): { ok: true; value: string[] } | { ok: false; error: string } {
  if (AUDIT_WORDS.has(scope.toLowerCase())) return { ok: false, error: `«${scope}» es una palabra reservada de la auditoría; usa la ruta de la carpeta.` };
  const out = ['/auditoria-suite', form.target];
  if (scope) out.push(quote(scope));
  if (form.quick) {
    out.push('rápida');
    return { ok: true, value: out };
  }
  const fronts = pick(FRONTS, form.fronts);
  if (fronts.length === 0) return { ok: false, error: 'Marca al menos un frente o elige la auditoría rápida.' };
  if (fronts.length < FRONTS.length) out.push(`frentes=${fronts.join(',')}`);
  return { ok: true, value: out };
}
