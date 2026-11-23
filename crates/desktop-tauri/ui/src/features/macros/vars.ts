/**
 * Variables de las macros: `{proyecto}`, `{rama}`, `{selección}` y `{archivos@}`, más los datos de un formulario.
 * `{{` y `}}` escriben una llave literal. Una variable que no existe o que no tiene valor es un error explícito:
 * nunca se envía una receta a medio resolver.
 */
import { mention } from '../chat/completion.ts';

/** Variables que aporta la app (el formulario de una macro puede añadir las suyas). */
const BUILTIN_VARS = ['proyecto', 'rama', 'selección', 'archivos@'] as const;
export type BuiltinVar = (typeof BUILTIN_VARS)[number];

/** Por qué falló una interpolación. */
export type VarErrorCode = 'unknown' | 'empty';

/** Error de variable: `variable` es el nombre tal como se escribió, sin llaves. */
export class MacroVarError extends Error {
  constructor(readonly code: VarErrorCode, readonly variable: string) {
    super(code === 'unknown' ? `Variable desconocida: {${variable}}` : `La variable {${variable}} no tiene valor ahora`);
    this.name = 'MacroVarError';
  }
}

/** Valores disponibles al interpolar; la ausencia de la clave significa «variable desconocida». */
export type VarValues = Readonly<Record<string, string>>;

/** Llave literal (`{{`, `}}`) o variable `{nombre}` (sin espacios ni llaves dentro). */
const TOKEN = /\{\{|\}\}|\{([^{}\s]+)\}/g;

/** Nombres de las variables que aporta la app. */
export function builtinVars(): readonly string[] {
  return BUILTIN_VARS;
}

/**
 * Variables que usa una plantilla, en orden de aparición y sin repetir.
 *
 * @param template texto con variables.
 * @returns nombres sin llaves.
 */
export function varsIn(template: string): string[] {
  const names = new Set<string>();
  for (const m of template.matchAll(TOKEN)) if (m[1] !== undefined) names.add(m[1]);
  return [...names];
}

/**
 * Sustituye las variables de una plantilla.
 *
 * @param template texto con variables.
 * @param values valores por nombre; una clave ausente es una variable desconocida y un valor vacío, una sin valor.
 * @returns el texto resuelto.
 * @throws MacroVarError si alguna variable no existe o está vacía.
 */
export function interpolate(template: string, values: VarValues): string {
  return template.replace(TOKEN, (token, name: string | undefined) => {
    if (name === undefined) return token === '{{' ? '{' : '}';
    if (!Object.hasOwn(values, name)) throw new MacroVarError('unknown', name);
    const value = values[name];
    if (value.trim() === '') throw new MacroVarError('empty', name);
    return value;
  });
}

/**
 * Archivos como menciones `@ruta` separadas por espacio (las que entiende el compositor).
 *
 * @param paths rutas relativas al proyecto.
 */
export function formatFiles(paths: readonly string[]): string {
  return paths.map((p) => mention(p).trimEnd()).join(' ');
}

/**
 * Archivos mencionados con `@ruta` o `@"ruta con espacios"` en un texto (p. ej. el borrador del compositor).
 *
 * @param text texto con menciones; un `@` pegado a una palabra (un correo) no cuenta.
 * @returns rutas sin repetir, en orden de aparición.
 */
export function mentionsIn(text: string): string[] {
  const paths = new Set<string>();
  for (const m of text.matchAll(/(?<=^|\s)@(?:"([^"\n]+)"|(\S+))/g)) paths.add(m[1] ?? m[2]);
  return [...paths];
}

/** Contexto del que salen las variables de la app. */
export interface MacroContext {
  proyecto: string;
  rama: string;
  /** Texto seleccionado en la página. */
  seleccion: string;
  /** Archivos mencionados con `@` o elegidos por la persona. */
  archivos: readonly string[];
}

/**
 * Valores de las variables a partir del contexto y de los datos del formulario.
 * Los datos del formulario no pueden pisar las variables de la app.
 *
 * @param ctx contexto actual.
 * @param inputs datos del formulario por nombre.
 */
export function valuesFrom(ctx: MacroContext, inputs: VarValues = {}): VarValues {
  return {
    ...inputs,
    proyecto: ctx.proyecto,
    rama: ctx.rama,
    'selección': ctx.seleccion,
    'archivos@': formatFiles(ctx.archivos),
  };
}
