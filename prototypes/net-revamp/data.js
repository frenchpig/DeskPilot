/* Datos simulados compartidos por todas las vistas de la maqueta (nada de esto toca el backend). */
window.NETDATA = {
  agents: { claude: "Claude", codex: "Codex", cursor: "Cursor" },
  projects: [
    { id: "api-core", name: "api-core", path: "~/work/api-core", branch: "feat/auth" },
    { id: "web-ui", name: "web-ui", path: "~/work/web-ui", branch: "main" },
    { id: "infra", name: "infra", path: "~/work/infra", branch: "chore/ci" },
    { id: "docs-site", name: "docs-site", path: "~/work/docs-site", branch: "main" },
  ],
  /* st: work (trabajando) | wait (te espera) | idle (en calma) | err (falló) | done (listo) */
  sessions: [
    { id: "s1", project: "api-core", title: "sesión 1", agent: "claude", st: "wait", act: "Permiso: Bash rm -rf ./dist", relay: false },
    { id: "s2", project: "api-core", title: "refactor auth", agent: "codex", st: "work", act: "Edit src/auth/token.rs", relay: false },
    { id: "s3", project: "web-ui", title: "tabla de pedidos", agent: "cursor", st: "idle", act: "", relay: false },
    { id: "s4", project: "web-ui", title: "migrar a Svelte 5", agent: "claude", st: "done", act: "Listo", relay: true },
    { id: "s5", project: "infra", title: "pipeline CI", agent: "claude", st: "err", act: "Falló: cargo test", relay: false },
  ],
  missions: [
    { id: "m1", goal: "Migrar el módulo de pagos a la nueva API", team: "Pagos", stage: "ejecución", progress: 62, cost: "$3.41", ago: "hace 2 min", att: "permission", state: "running" },
    { id: "m2", goal: "Auditar dependencias y subir versiones menores", team: "Mantenimiento", stage: "aprobación", progress: 28, cost: "$0.92", ago: "hace 11 min", att: "approval", state: "running" },
    { id: "m3", goal: "Documentar endpoints públicos", team: "Docs", stage: "revisión", progress: 90, cost: "$1.18", ago: "hace 38 min", att: "paused", state: "paused" },
    { id: "m4", goal: "Quitar flags de experimento antiguos", team: "Mantenimiento", stage: "lista", progress: 100, cost: "$0.55", ago: "ayer", att: "done", state: "done" },
  ],
  teams: [
    { id: "t1", name: "Pagos", members: [["coord", "claude", "api-core", "opus"], ["backend", "codex", "api-core", "gpt-5"], ["tests", "cursor", "web-ui", "auto"]] },
    { id: "t2", name: "Mantenimiento", members: [["coord", "claude", "infra", "sonnet"], ["deps", "codex", "infra", "gpt-5"]] },
    { id: "t3", name: "Docs", members: [["coord", "claude", "docs-site", "sonnet"], ["redactor", "cursor", "docs-site", "auto"]] },
  ],
  daemons: [
    { id: "RV", name: "revisor", st: "work", task: "Revisando diff de token.rs" },
    { id: "EX", name: "explorador", st: "done", task: "Mapa de src/auth" },
    { id: "AN", name: "analista", st: "err", task: "Timeout al leer lockfile" },
    { id: "CN", name: "constructor", st: "work", task: "Implementando refresh de token" },
  ],
  usage: {
    claude: { five: 62, week: 41, ctx: 62, pace: 55 },
    codex: { five: 18, week: 66, ctx: 34, pace: 40 },
    cursor: { five: null, week: null, ctx: 12, pace: null },
  },
  models: ["opus-5.5", "sonnet-5.5", "haiku-5.5"],
  modes: ["Preguntar", "Plan", "Automático", "Aceptar ediciones", "Auto", "Sin permisos", "A petición", "Solo de confianza", "Si falla", "Nunca"],
};
