/** Macros predefinidas. Son plantillas: editar una crea una copia propia (`origin: 'custom'`) y `reset` vuelve a la original. */
import type { Macro } from './model.ts';

/** Prompt base de «Planificar»: clasifica la tarea y carga la skill que corresponde antes de planear. */
export const PLAN_PROMPT = [
  'Planifica la tarea siguiente en el proyecto {proyecto} sin modificar código todavía.',
  'Antes de planear, clasifícala y carga la skill que corresponde:',
  '- Si es de interfaz (pantallas, componentes, estilos, UX), usa ui-skills y, para diseñar o pulir, impeccable.',
  '- Si es de ingeniería, usa la skill orch-* que encaje: orch-add-feature (capacidad nueva), orch-fix-defect (bug),',
  '  orch-change-feature (cambiar un comportamiento existente) u orch-refine-code (refactor sin cambiar comportamiento).',
  'Entrega el plan con pasos ordenados, archivos que se tocan, riesgos y cómo se verifica cada paso.',
  'Tarea: ',
].join('\n');

/** Las siete macros que trae la app. */
export const DEFAULT_MACROS: readonly Macro[] = [
  {
    id: 'planificar',
    name: 'Planificar',
    description: 'Abre una sesión nueva pidiendo plan y deja el prompt de planificación en el compositor.',
    mode: 'composer',
    prompt: PLAN_PROMPT,
    fields: [],
    steps: [{ kind: 'sesion', effort: 'medium', planPrompt: true }],
    origin: 'default',
  },
  {
    id: 'revisar-rama',
    name: 'Revisar la rama',
    description: 'Pide una revisión de los cambios de la rama actual.',
    mode: 'send',
    prompt: 'Revisa los cambios de la rama {rama} del proyecto {proyecto}: busca bugs, regresiones, problemas de seguridad y archivos ajenos al cambio. Resume los hallazgos por gravedad con archivo:línea.',
    fields: [],
    steps: [],
    origin: 'default',
  },
  {
    id: 'explicar-seleccion',
    name: 'Explicar la selección',
    description: 'Pide que se explique el texto seleccionado.',
    mode: 'composer',
    prompt: 'Explica con claridad qué hace esto y por qué, y señala cualquier riesgo:\n\n{selección}',
    fields: [],
    steps: [],
    origin: 'default',
  },
  {
    id: 'estado-repositorio',
    name: 'Estado del repositorio',
    description: 'Muestra en la terminal la rama y los cambios pendientes.',
    mode: 'none',
    prompt: '',
    fields: [],
    steps: [{ kind: 'shell', command: 'git status --short --branch' }],
    origin: 'default',
  },
  {
    id: 'compactar',
    name: 'Compactar el contexto',
    description: 'Lanza /compact en la sesión activa.',
    mode: 'none',
    prompt: '',
    fields: [],
    steps: [{ kind: 'slash', command: 'compact' }],
    origin: 'default',
  },
  {
    id: 'limpiar-ramas',
    name: 'Limpiar ramas fusionadas',
    description: 'Borra las ramas locales ya fusionadas (git branch -d: nunca borra una que no lo esté).',
    mode: 'none',
    prompt: '',
    fields: [],
    steps: [{ kind: 'shell', command: "git branch --merged | grep -vE '^\\*|^\\s*(main|master|dev)$' | xargs -r git branch -d", destructive: true }],
    origin: 'default',
  },
  {
    id: 'mision-desde-objetivo',
    name: 'Misión desde un objetivo',
    description: 'Pide equipo y objetivo, e inicia una misión coordinada.',
    mode: 'form',
    prompt: '',
    fields: [
      { name: 'equipo', label: 'Equipo', required: true },
      { name: 'objetivo', label: 'Objetivo', required: true },
    ],
    steps: [{ kind: 'mision', team: '{equipo}', objective: '{objetivo}' }],
    origin: 'default',
  },
];
