/* Datos simulados con la forma de QuestionView (interactions.ts) y SwarmAgent (panels/model.ts), más los campos propuestos: preview, model y parent. */
window.PROTO_DATA = {
  ask3: [
    {
      key: 'ubicacion', header: 'Ubicación', multi: false,
      question: '¿Dónde mostramos las preguntas del agente?',
      options: [
        { label: 'Hoja sobre el chat', description: 'Cubre la conversación; el swarm y el compositor siguen a la vista. Se puede minimizar.',
          preview: '┌ chat ─────────────────┐\n│ ┌ hoja ─────────────┐ │\n│ │ ◆ Pregunta  1 de 3│ │\n│ │ ▢ opción 1        │ │\n│ │ ▢ opción 2        │ │\n│ │ [Atrás] [Siguiente]│ │\n│ └───────────────────┘ │\n│ ◔◔◔ 3 subagentes      │\n│ [ compositor        ] │\n└───────────────────────┘' },
        { label: 'Dock inferior (como hoy)', description: 'Tarjeta en el 30 % inferior, con scroll interno.',
          preview: '┌ chat ─────────────────┐\n│ mensajes…             │\n│ mensajes…             │\n├───────────────────────┤\n│ ◆ Pregunta (sticky)   │\n│ ▢ opción 1   ← scroll │\n│ [Enviar] (sticky)     │\n│ [ compositor        ] │\n└───────────────────────┘' },
        { label: 'Modal centrado', description: 'Dialog de 760 px; bloquea el resto de la app.',
          preview: '┌ app ─────────────────────────┐\n│░░░░┌ modal ───────────┐░░░░░│\n│░░░░│ ◆ Pregunta       │░░░░░│\n│░░░░│ ▢ opción 1       │░░░░░│\n│░░░░└──────────────────┘░░░░░│\n└──────────────────────────────┘' }
      ]
    },
    {
      key: 'atajos', header: 'Atajos', multi: true,
      question: '¿Qué atajos de teclado activamos en la hoja?',
      options: [
        { label: '1–9 eligen opción', description: 'Solo con el foco fuera de campos de texto.' },
        { label: 'Enter avanza', description: 'En el último paso envía.' },
        { label: 'Esc minimiza', description: 'Nunca cancela: para descartar hay un botón con confirmación.' },
        { label: 'Alt+← vuelve atrás', description: 'Navegación entre preguntas.' }
      ]
    },
    {
      key: 'terminados', header: 'Subagentes', multi: false,
      question: '¿Qué hacemos con los subagentes que terminan?',
      options: [
        { label: 'Atenuarlos hasta cerrar la ronda', description: 'Se ven en 1 línea; los fallidos quedan fijados arriba.' },
        { label: 'Ocultarlos al terminar', description: 'Comportamiento actual: un fallo desaparece sin aviso.' }
      ]
    }
  ],
  ask1: [
    {
      key: 'rama', header: 'Rama', multi: false,
      question: '¿Trabajo el rediseño en un worktree aparte?',
      options: [
        { label: 'Sí, feat/hoja-preguntas', description: 'Toca 4+ archivos: rama propia hasta aprobar.' },
        { label: 'No, en master', description: 'Solo si es un cambio pequeño.' }
      ]
    }
  ],
  /* Tiempos en segundos desde el inicio de la ronda. */
  swarm: {
    orchestrator: { title: 'Orquestador', model: 'opus-5.5' },
    agents: [
      { id: 'a1', kind: 'explorador', model: 'haiku', title: 'Localizar componentes del chat', start: 0, dur: 11,
        prompt: 'Encuentra dónde se renderizan QuestionForm, PermissionCard y SwarmLive y qué estilos los limitan.',
        tools: [[0.5, 'Glob', 'features/chat/*.svelte'], [2, 'Grep', '«QuestionForm»'], [4, 'Read', 'ChatView.svelte:218-282'], [7, 'Read', 'QuestionForm.svelte'], [9, 'Grep', '«max-height: 30%»']],
        rate: 1400, result: 'El dock tiene max-height: 30 % con cabecera y acciones sticky; queda ~1 opción visible.' },
      { id: 'a2', kind: 'analista', model: 'sonnet', title: 'Auditar la vista de subagentes', start: 1, dur: 24,
        prompt: 'Lente visual-ux sobre SwarmLive, SwarmBox y AgentInspector. Máximo 6 hallazgos.',
        tools: [[0.5, 'Skill', 'improve-ui'], [3, 'Read', 'SwarmLive.svelte'], [7, 'Read', 'SwarmAgent.svelte'], [11, 'Read', 'SwarmBox.svelte'], [15, 'Read', 'Gantt.svelte'], [19, 'Read', 'AgentInspector.svelte'], [22, 'Grep', '«STATUS» en panels/']],
        rate: 2100, result: '6 hallazgos: árbol con fichas, una sola lista con pistas y un módulo de estado común.' },
      { id: 'a3', kind: 'constructor', model: 'sonnet', title: 'Implementar la hoja de preguntas', start: 3, dur: 34,
        prompt: 'Crea QuestionSheet.svelte con pasos, atajos 1–9 y chip minimizado en el dock.',
        tools: [[1, 'Read', 'interactions.ts'], [4, 'Agent', 'explorador: tokens de pieles'], [12, 'Write', 'QuestionSheet.svelte'], [18, 'Edit', 'ChatView.svelte'], [24, 'Bash', 'pnpm check'], [29, 'Bash', 'pnpm test interactions']],
        rate: 2600, result: 'QuestionSheet creado; ChatView monta la hoja sobre .chat__stage. Tests en verde.' },
      { id: 'a31', parent: 'a3', kind: 'explorador', model: 'haiku', title: 'Buscar tokens de superficie en las pieles', start: 7, dur: 8,
        prompt: 'Lista --surface-*, --accent-soft y --pane-radius en themes/*/tokens.css.',
        tools: [[0.5, 'Glob', 'themes/*/tokens.css'], [2, 'Grep', '«--surface-2»'], [5, 'Grep', '«--pane-radius»']],
        rate: 900, result: '15 pieles definen --surface-2; 3 no definen --pane-radius (usan el valor base).' },
      { id: 'a4', kind: 'revisor', model: 'opus', title: 'Revisar foco y teclado de la hoja', start: 5, dur: 13, fail: 'Tiempo de espera agotado del puente MCP (30 s)',
        prompt: 'Comprueba gestión de foco, Esc acotado y colisión de 1–9 con atajos globales.',
        tools: [[1, 'Read', 'features/shell/keys.ts'], [5, 'Grep', '«Digit» en shell/'], [9, 'mcp', 'agent-team.session_snapshot']],
        rate: 1800 },
      { id: 'a5', kind: 'codex', model: 'gpt-5', title: 'Tests de interactions.ts', start: 9, dur: 22,
        prompt: 'Añade casos: etiquetas duplicadas, keys repetidas, 0 preguntas válidas.',
        tools: [[1, 'Read', 'interactions.test.ts'], [6, 'Edit', 'interactions.test.ts'], [14, 'Bash', 'vitest run interactions'], [19, 'Bash', 'vitest run interactions']],
        rate: 1500, result: '4 tests nuevos; uno falla a propósito (F3: keys duplicadas pisan respuestas).' }
    ]
  }
};
