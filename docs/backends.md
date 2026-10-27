---
title: Backends alternativos
description: Codex y Cursor Agent como agente principal, protocolo verificado
order: 40
updated: 2026-10-17
---

# Backends alternativos: Codex y Cursor Agent

## Coordinación por defecto

Las sesiones normales de Claude, Codex y Cursor arrancan con la skill `orquestador` activa. Se configura desde **Alt+S → Sesiones → orchestrator** o con `[sessions] orchestrator = false` en `config.toml` para desactivarla en sesiones nuevas. Reabrir o reiniciar una pestaña carga la configuración actual; los procesos que ya están abiertos conservan sus instrucciones.

Se usa primero `~/.claude/skills/orquestador/SKILL.md`, después `~/.agents/skills/orquestador/SKILL.md` y, si no está instalada, la copia incluida en la app. Una skill local vacía o ilegible produce un error visible al abrir la sesión. No se sobrescribe la skill compartida. El usuario puede pedir salir del modo dentro de una conversación, también si se retoma después.

Claude recibe la política como instrucciones adicionales, Codex como `developer_instructions` en sus turnos y Cursor como contexto de cada mensaje en todos sus modos. Delegan con las capacidades disponibles en cada proveedor; si faltan herramientas de delegación, deben indicarlo. La configuración no instala capacidades, cambia modelos ni concede permisos adicionales.

**Misiones sigue usando `team-coordinator`** y el servicio para repartir encargos. Sus miembros no reciben la activación automática de `orquestador` propia de las pestañas normales.

Spike de protocolos (2026-10-17). Versiones probadas: `codex-cli 0.158.0` (`codex app-server`, experimental) y `cursor-agent 2026.10.16-e3cb207`. Todo lo marcado "verificado" salió de una sesión real guardada en `tests/fixtures/`; lo marcado "sin verificar" se dedujo del esquema o de la ayuda del CLI.

Fixtures:

| Archivo | Contenido |
|---|---|
| `tests/fixtures/codex/session.jsonl` | 2 turnos (`ls -la` con aprobación, luego `echo hola > nota.txt` con aprobación). Una línea por mensaje: `{"dir":"out"\|"in","msg":{...}}`. `out` = cliente→servidor, `in` = servidor→cliente. |
| `tests/fixtures/codex/session-extra.jsonl` | `model/list`, `account/rateLimits/read`, turno con imagen local, cambio de modelo (`gpt-6-luna`), interrupción real (`turn/interrupt`). |
| `tests/fixtures/codex/session-resume.jsonl` | Proceso nuevo: `thread/resume` de un thread de `session-extra` y un turno posterior. |
| `tests/fixtures/cursor/turn1.jsonl` | Turno con herramientas (`ls` por shell + lectura de archivo), con `--stream-partial-output`. |
| `tests/fixtures/cursor/turn2.jsonl` | Segundo turno con `--resume <session_id>`, sin herramientas. |
| `tests/fixtures/cursor/turn-edit.jsonl` | Lectura + edición de archivo (`editToolCall` con diff). |
| `tests/fixtures/cursor/turn-create-plan.jsonl` | `createPlanToolCall` → caja PLAN. |
| `tests/fixtures/cursor/models.txt` | Salida de referencia de `cursor-agent models`. |

Los fixtures de Codex se filtraron: se quitaron las notificaciones `turn/moderationMetadata` (ruido grande, sin uso) y se ocultaron `balance` e `installationId`. Cursor está sin tocar.

---

## 1. Codex (`codex app-server`)

### Transporte

- `codex app-server` por stdio: **JSON-RPC 2.0 sin el campo `"jsonrpc"`**, un objeto JSON por línea (NDJSON).
- Peticiones cliente→servidor: `{"id":N,"method":...,"params":...}`. Notificaciones: sin `id`. Peticiones servidor→cliente (aprobaciones) traen `id` (numérico, empieza en 0, independiente de los nuestros) y esperan `{"id":<mismo>,"result":{...}}`.
- Esquema oficial: `codex app-server generate-json-schema --out <dir>` (`ClientRequest.json`, `ServerNotification.json`, `ServerRequest.json`, `v2/*`). Los campos son camelCase.
- Un solo proceso puede alojar varios threads; cada notificación lleva `threadId` y `turnId`.
- `stderr` no aportó nada útil (se descartó). El proceso se arranca con cualquier cwd; el cwd real del thread va en `thread/start`.

### Handshake (verificado)

1. `-> {"id":1,"method":"initialize","params":{"clientInfo":{"name":"agent-team","title":"...","version":"x"},"capabilities":{"experimentalApi":true}}}`
2. `<- {"id":1,"result":{"userAgent":...,"codexHome":...,"platformFamily":...,"platformOs":...}}`
3. `-> {"method":"initialized"}` (notificación, sin id).

`experimentalApi:true` es necesario para campos experimentales (p. ej. `thread/settings/updated`). `capabilities.optOutNotificationMethods` permite silenciar notificaciones ruidosas (`mcpServer/startupStatus/updated`, `hook/*`, `remoteControl/status/changed`).

### Crear thread (verificado)

```
-> thread/start {cwd, approvalPolicy, sandbox, model?, ...}
<- result {thread:{id,...}, model, modelProvider, approvalPolicy, sandbox:{type:...}, cwd, reasoningEffort, ...}
<- notificación thread/started
```

- `approvalPolicy`: `"untrusted"` (pide aprobación salvo comandos conocidos como seguros), `"on-request"` (el modelo decide cuándo pedirla), `"never"`, o `{"granular":{...}}`.
- `sandbox` (modo): `"read-only"`, `"workspace-write"`, `"danger-full-access"`. En `turn/start` el equivalente es `sandboxPolicy` como objeto (`{"type":"workspaceWrite","writableRoots":[],"networkAccess":false}`, `readOnly`, `dangerFullAccess`).
- Con `approvalPolicy:"untrusted"` + `workspace-write`, hasta `ls -la` pidió aprobación (verificado).
- `thread.id` (UUIDv7) es el id de sesión a persistir para reanudar.

### Turnos (verificado)

`turn/start {threadId, input:[...], model?, effort?, approvalPolicy?, sandboxPolicy?, cwd?, outputSchema?}` responde de inmediato con `{turn:{id,status:"inProgress"}}`; el contenido llega por notificaciones.

`input` es una lista de `UserInput`:
- `{"type":"text","text":"..."}`
- `{"type":"localImage","path":"/ruta/img.png"}` (verificado: el modelo describió una imagen roja) o `{"type":"image","url":"data:..."|"https://..."}` (sin verificar).
- `skill` / `mention` (`{name,path}`), `audio`/`localAudio`.

Secuencia típica de un turno con comando (ver `session.jsonl`):

```
thread/status/changed {status:{type:"active"}}
turn/started {turn:{id,status:"inProgress",startedAt}}
item/started   userMessage ; item/completed userMessage       (eco del input)
item/started   agentMessage {phase:"commentary"|"final_answer", text:""}
item/agentMessage/delta {itemId, delta}   ×N
item/completed agentMessage {text}
item/started   commandExecution {id,command:"/bin/bash -lc 'ls -la'",cwd,status:"inProgress",commandActions}
item/commandExecution/requestApproval   <-- PETICIÓN servidor→cliente (id propio)
   -> {id, result:{decision:"accept"}}
serverRequest/resolved {requestId}
item/completed commandExecution {aggregatedOutput,exitCode,durationMs,status:"completed"}
thread/tokenUsage/updated {tokenUsage:{total,last,modelContextWindow}}
account/rateLimits/updated {rateLimits:{primary:{usedPercent,windowDurationMins,resetsAt},...}}
item/started/delta/completed agentMessage (phase "final_answer")
thread/tokenUsage/updated ; account/rateLimits/updated
hook/started, hook/completed   (hooks de ~/.codex/hooks.json; ruido para el TUI)
thread/status/changed {status:{type:"idle"}}
turn/completed {turn:{id,status:"completed"|"interrupted"|"failed",durationMs,error}}
```

Notas:
- `turn/completed.turn.items` solo trae un resumen (`itemsView:"summary"`); la fuente de verdad son los `item/*` previos.
- Un mismo turno puede tener varios `agentMessage`: `phase:"commentary"` (narración previa a herramientas) y `phase:"final_answer"`.
- `thread/status/changed` toma valores `active`, `idle`, `systemError`. Si el modelo es inválido llega `error {error:{message,codexErrorInfo},willRetry:false}` + `turn/completed` con `status:"failed"` y `turn.error` (verificado con un modelo no soportado por la cuenta ChatGPT).
- Tipos de `ThreadItem` (esquema): `userMessage, agentMessage, reasoning, commandExecution, fileChange, mcpToolCall, dynamicToolCall, webSearch, imageView, plan, collabAgentToolCall, contextCompaction, ...`. Verificado solo `userMessage`, `agentMessage`, `commandExecution`. `fileChange {changes:[{path,kind,diff}],status}` y `item/fileChange/requestApproval` son **sin verificar** (solo esquema); también hay `item/fileChange/outputDelta`, `item/commandExecution/outputDelta`, `turn/diff/updated`, `turn/plan/updated`, `item/reasoning/*Delta`.

### Aprobaciones (verificado para comandos)

Petición servidor→cliente:

```
<- {"id":0,"method":"item/commandExecution/requestApproval","params":{
     "kind":"command","threadId","turnId","itemId","command":"/bin/bash -lc 'ls -la'","cwd",
     "commandActions":[...],"proposedExecpolicyAmendment":["ls","-la"],
     "availableDecisions":["accept",{"acceptWithExecpolicyAmendment":{"execpolicy_amendment":["ls","-la"]}},"cancel"]}}
-> {"id":0,"result":{"decision":"accept"}}
```

Decisiones de comando: `accept`, `acceptForSession`, `{acceptWithExecpolicyAmendment:{execpolicy_amendment:[...]}}`, `{applyNetworkPolicyAmendment:{...}}`, `decline` (sigue el turno), `cancel` (deniega e interrumpe el turno). Usar solo las que aparezcan en `availableDecisions`.
Para cambios de archivo: `item/fileChange/requestApproval` → `{"decision":"accept"|"acceptForSession"|"decline"|"cancel"}`.
Otras peticiones servidor→cliente (esquema, sin verificar): `item/permissions/requestApproval`, `item/tool/requestUserInput` (equivale a AskUserQuestion), `mcpServer/elicitation/request`, `item/tool/call`. Si el TUI no las soporta debe responder un `error` JSON-RPC (`{"id":N,"error":{"code":-32601,"message":"..."}}`) para no colgar el turno.
Tras responder llega `serverRequest/resolved {requestId}` (también si otro cliente la resuelve).

### Interrumpir (verificado)

`-> turn/interrupt {threadId, turnId}` → `<- result {}` y luego `turn/completed` con `status:"interrupted"` (en ~10 ms; llegó un último `thread/tokenUsage/updated`). El `turnId` sale de la respuesta a `turn/start` o de `turn/started`.
También existe `turn/steer {threadId, expectedTurnId, input}` para añadir input a un turno en curso (sin verificar).

### Reanudar y cambiar de modelo (verificado)

- Reanudar: proceso nuevo, `initialize`/`initialized`, y `thread/resume {threadId, approvalPolicy?, sandbox?, excludeTurns?:true}`. Responde con `thread` (con historial salvo `excludeTurns:true`, que es lo recomendado: el modo por defecto emite `deprecationNotice`) y reemite `thread/tokenUsage/updated` (útil para pintar el contexto al reabrir). Luego `turn/start` normal. Otros: `thread/fork`, `thread/list`, `thread/read`, `thread/turns/list`, `thread/compact/start`, `thread/name/set`.
- Cambiar modelo: campos `model` y `effort` en `turn/start` (o `thread/resume`/`thread/start`); **persisten para los turnos siguientes** (el servidor emite `thread/settings/updated`) y se heredan al reanudar. Un id inválido no falla en `turn/start` sino al ejecutar el turno (`turn/completed status:"failed"`).
- Listar modelos: `model/list {}` (paginado con `cursor`), cada uno con `id, displayName, isDefault, hidden, supportedReasoningEfforts, defaultReasoningEffort, inputModalities, upgrade`.
- Cuenta/límites: `account/rateLimits/read` (respuesta con `rateLimits`, `ordinaryUsageAllowed`), `account/read`, `account/usage/read`.

### Modelos de la cuenta probada (`model/list`, cuenta ChatGPT Pro)

| id | Esfuerzos | Notas |
|---|---|---|
| `gpt-6-astra` | low, medium (def), high, xhigh, max, ultra | default de la cuenta |
| `gpt-6-sol` | low, medium (def), high, xhigh, max, ultra | |
| `gpt-6-luna` | low, medium (def), high, xhigh, max | usado en el fixture |
| `gpt-5.6-sol` | low (def), medium, high, xhigh, max, ultra | |
| `gpt-5.6-terra` | low, medium (def), high, xhigh, max, ultra | |
| `gpt-5.6-luna` | low, medium (def), high, xhigh, max | |

Todos aceptan texto e imagen. La lista depende de la cuenta; ids que no figuren (p. ej. `gpt-5.4-mini`) fallan con 400 "not supported when using Codex with a ChatGPT account". `modelContextWindow` observado: 258400.

### Mapeo Codex → `Event`

| `Event` | Origen en Codex | Notas |
|---|---|---|
| `Init {session_id, model, permission_mode}` | respuesta de `thread/start` / `thread/resume` | `session_id = thread.id`, `model = result.model`, `permission_mode` = `approvalPolicy` (+ sandbox) como texto |
| `TextDelta` | `item/agentMessage/delta.delta` | `parent = None` |
| `AssistantText` | `item/completed` con `item.type=="agentMessage"` → `item.text` | emitir también para `commentary`; el TUI puede distinguirlo por `phase` si quiere |
| `ToolUse {id,name,input}` | `item/started` | `commandExecution` → `name:"Bash"`, `input:{command, cwd}`; `fileChange` → `"Edit"`, `input:{changes}`; `mcpToolCall` → `"mcp__<server>__<tool>"`, `input=arguments`; `webSearch` → `"WebSearch"`. `id = item.id` |
| `ToolResult {id,is_error,text}` | `item/completed` del mismo tipo | `text = aggregatedOutput`; `is_error = exitCode != 0 \|\| status in {failed,declined}` |
| `AssistantUsage` | `thread/tokenUsage/updated.tokenUsage.last` | `Usage{input = inputTokens - cachedInputTokens - cacheWriteInputTokens, cache_read = cachedInputTokens, cache_create = cacheWriteInputTokens, output = outputTokens}`. En Codex `inputTokens` ya incluye lo cacheado (verificado: total = input + output), por eso se resta. `total` es acumulado del thread, `last` es la última llamada: `context()` = `last.inputTokens` |
| `TurnResult` | `turn/completed` | `duration_ms = turn.durationMs`; `stop_reason = turn.status`; `is_error = status != "completed"` (replica que Claude cierra con error un turno interrumpido); `cost_usd = 0.0` (no hay costo por turno; solo saldo de créditos en rate limits); `context_window` = último `modelContextWindow`; `usage` = último `total`/`last` visto |
| `Permission {request_id, tool, input, suggestions, description}` | `item/commandExecution/requestApproval` y `item/fileChange/requestApproval` | `request_id` = `id` JSON-RPC pasado a String (hay que devolverlo como número); `tool:"Bash"`/`"Edit"`; `input:{command,cwd}`; `suggestions = availableDecisions`; `description = reason` |
| `Ask` | `item/tool/requestUserInput` | formulario existente de opciones/texto; respuestas por id de pregunta, cancelación con `answers:{}`; verificado con Codex real |
| `PlanUpdated` | `turn/plan/updated` | convierte fases pendientes/en curso/terminadas al panel existente |
| `AssistantText` / `TextDelta` | `item/completed` tipo `plan` / `item/plan/delta` | propuesta de planificación en el chat |
| `ModelCatalog` | `model/list` | páginas acumuladas sin modelos ocultos; F7 lo usa cuando `codex.model_cycle` está vacío |
| `RateLimit` | `account/rateLimits/updated.rateLimits` | `usedPercent/100` → `utilization`; ventana por `windowDurationMins` (10080 → `seven_day`; 300 → `five_hour`); `resetsAt` ya es epoch en segundos. En la cuenta probada solo llegó `primary` semanal (`secondary:null`). Las notificaciones son parciales: fusionar con el último valor |
| `Status` | `thread/status/changed.status.type` | `active`/`idle`/`systemError` |
| `SlashCommands` | `skills/list` | sin verificar; Codex no tiene `/` equivalentes en el protocolo |
| `PermissionMode` | `thread/settings/updated.threadSettings.approvalPolicy` | llega al cambiar ajustes por turno |
| `ControlOk/ControlError` | respuesta/`error` JSON-RPC a peticiones nuestras | el `id` de la petición hace de `request_id` |
| `Reset` | no hay `/clear`; crear otro `thread/start` | |
| `UserText` | `item/*` `userMessage` | solo eco; el TUI no lo necesita |
| `TaskStarted/Progress/Done` | `collabAgentToolCall`, `subAgentActivity` (esquema) | el swarm los consume cuando el traductor los emite. Cursor los mapea desde `task` / `collabAgent` / MCP Task y `subAgentActivity`. Codex: esquema, aún sin traductor |
| ignorar | `mcpServer/*`, `hook/*`, `remoteControl/*`, `account/updated`, `warning`, `deprecationNotice`, `item/reasoning/*` (razonamiento), `turn/diff/updated` | |

### Acciones del TUI sobre Codex

| Acción | Mensaje |
|---|---|
| Enviar mensaje | `turn/start {threadId, input:[{type:"text",text}, {type:"localImage",path}...]}` |
| Interrumpir | `turn/interrupt {threadId, turnId}` |
| Aprobar / denegar | responder la petición con `{"id":<id original>,"result":{"decision":"accept"\|"acceptForSession"\|"decline"\|"cancel"}}` |
| Cambiar modelo / esfuerzo | `collaborationMode.settings.model` y `reasoning_effort` en el siguiente `turn/start`; CONFIG expone `codex.reasoning_effort` para nuevas sesiones |
| Cambiar modo de permisos | `approvalPolicy` / `sandboxPolicy` en `turn/start` |
| Reanudar | `thread/resume {threadId}` tras `initialize` |
| Normal / Plan | botón de modo, `/normal` o `/plan`; `turn/start.collaborationMode.mode` es `default` o `plan`, con `developer_instructions:null` para las instrucciones nativas |
| Compactar | `thread/compact/start`; la pestaña queda ocupada hasta terminar, y los mensajes esperan en su cola |

### Integración de planificación (2026-10-18)

Planificación y aprobaciones son independientes: entrar y salir de Plan conserva `approvalPolicy` y el sandbox. `never` evita consultas de aprobación de ejecución, pero no elimina las restricciones del sandbox ni las preguntas de planificación. El sandbox se elige al abrir/reanudar; `danger-full-access` concede acceso completo. Los requisitos administrados del servidor siguen aplicándose.

La elección Normal/Plan se guarda por pestaña y se conserva al reiniciar su proceso. Para ejecutar una propuesta se vuelve a Normal y se envía la instrucción de implementarla. F8 mantiene su función de explorar los archivos de planes de Claude; el plan nativo de Codex aparece en el chat y sus fases en el panel.

La app espera la respuesta de `initialize` antes de crear o reanudar el thread. Al cerrar envía EOF y da al proceso un plazo acotado para liberar su escritor: matarlo inmediatamente dejaba `already has an active writer` al reanudar. Las preguntas resueltas se retiran, los ids JSON-RPC numéricos y de texto se conservan, y un error al responder mantiene el formulario para reintentar.

Verificación: pruebas de protocolo, configuración, formulario, persistencia y renderizado del panel; conversación real mínima y prueba `codex_plan_y_preguntas_de_verdad` (pregunta de Plan, respuesta, vuelta a Normal y reanudación inmediata) con Codex 0.158.0. Estas pruebas reales se ejecutan explícitamente con `cargo test <nombre> -- --ignored` y usan la cuenta local. La compactación y la paginación del catálogo también se contrastaron con el esquema de esa versión; no se afirma cobertura completa del protocolo.

### Limitaciones Codex

- Protocolo experimental: la API cambia entre versiones (ya hay `deprecationNotice` en `thread/resume`). Fijar la versión probada y tolerar campos desconocidos.
- No hay costo en USD por turno; el contexto sale de `modelContextWindow` + `last.inputTokens`.
- Rate limits: ventana semanal en la cuenta probada; la de 5 h no apareció (`secondary:null`).
- El `id` de las peticiones del servidor puede ser numérico o de texto; se conserva el tipo original al responder.
- Los hooks de `~/.codex/hooks.json` del usuario se ejecutan (`hook/started`); pueden alargar el cierre del turno.
- El protocolo de actividades de subagentes y las solicitudes especializadas de MCP/permisos (`mcpServer/elicitation/request`, `item/permissions/requestApproval`) aún no tienen interfaz propia; las solicitudes no soportadas se rechazan explícitamente. La app hereda la autenticación y la configuración nativa de Codex; no incorpora un gestor de login/plugins/MCP.

---

## 2. Cursor Agent (`cursor-agent -p`)

### Invocación

```
cursor-agent -p --output-format stream-json --stream-partial-output --trust --workspace <dir> [--resume <session_id>] [--model <id>] [--mode ask|plan] [--force] "<prompt>"
```

- **Un proceso por turno**: no hay protocolo bidireccional, termina tras el `result`. La continuidad es con `--resume <session_id>` (el `session_id` del `system/init`; verificado que el turno 2 recuerda el 1 y conserva el mismo `session_id`). `--continue` retoma la última.
- Prompt por **stdin**: funciona (`echo "..." | cursor-agent -p --output-format stream-json ...`, verificado). También como argumento posicional.
- No existe `--input-format`: no hay entrada `stream-json` ni forma de enviar mensajes a un proceso vivo.
- `--trust` evita el prompt de confianza del workspace. `--workspace` fija el cwd. `--add-dir` añade raíces.

### Eventos (NDJSON, verificado)

```
{"type":"system","subtype":"init","apiKeySource","cwd","session_id","model":"Auto","permissionMode":"default"}
{"type":"user","message":{"role":"user","content":[{"type":"text","text":...}]},"session_id"}      (eco del prompt)
{"type":"thinking","subtype":"delta","text":...,"session_id","timestamp_ms"}  ×N ; {"type":"thinking","subtype":"completed"}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":...}]},"session_id","timestamp_ms"}
{"type":"tool_call","subtype":"started"|"completed","call_id","tool_call":{"<nombre>ToolCall":{"args":{...},"result":{...}}},"model_call_id","session_id","timestamp_ms"}
{"type":"result","subtype":"success","duration_ms","duration_api_ms","is_error","result":"<texto>","session_id","request_id","usage":{"inputTokens","outputTokens","cacheReadTokens","cacheWriteTokens"}}
```

Con `--stream-partial-output` hay tres clases de `assistant`:
- **delta**: tiene `timestamp_ms` y **no** `model_call_id` (un fragmento de texto, decenas por turno).
- **segmento completo**: tiene `timestamp_ms` y `model_call_id` (texto íntegro previo a una llamada a herramienta).
- **cierre**: no tiene ninguno de los dos (texto íntegro del último segmento).
Los completos repiten lo ya enviado por deltas: si se pintan ambos, hay que descartarlos o sustituir el buffer. El `result.result` es la concatenación de todos los segmentos sin separador. Sin `--stream-partial-output` solo se esperan los completos (sin verificar).

`tool_call`: la clave interna identifica la herramienta: `shellToolCall` (`args.command`; resultado `{exitCode, stdout, stderr, executionTime}`), `readToolCall` (`args.path`; `result.success.content`), `editToolCall` (`args.path`; `result.success.{diffString, beforeFullFileContent, afterFullFileContent, linesAdded, linesRemoved}`), `globToolCall` (`args.globPattern`; `result.success.files`). Subagentes: `taskToolCall` / `collabAgentToolCall` / `mcpToolCall` (nombre `Task`) y `dynamicToolCall`/`callDynamicToolCall` con el mismo nombre → `ToolUse` name `"Task"` más `TaskStarted`/`TaskDone`. `subAgentActivity` o `tool_call` `progress` de Task → `TaskProgress`. Sin `call_id`/`task_id` o sin `description` no se crea nodo del swarm. Otros nombres probables (`grepToolCall`, `deleteToolCall`, `mcpToolCall` que no sea Task, ...) sin verificar. Resultado de fallo: otra clave en `result` en lugar de `success` (sin verificar). Las herramientas paralelas llegan intercaladas (started A, started B, completed B, completed A).
`usage` aparece solo en `result` (no por mensaje); no hay costo, ni `context_window`, ni rate limits, ni lista de slash commands.

### Aprobaciones y modos

- **No hay aprobaciones interactivas en `-p`**: ni evento de petición ni canal para responderla. Solo se controla por adelantado:
  - `--force`/`--yolo` ("Run Everything"): permite comandos salvo los denegados explícitamente.
  - `--mode ask` (solo Q&A, **verificado**: se negó a crear un archivo y no lo creó) y `--mode plan`/`--plan` (planificación, sin verificar).
  - `--auto-review` (clasificador del servidor auto-ejecuta lo seguro y "pregunta por el resto"; en `-p` sin canal de respuesta, comportamiento sin verificar).
  - `~/.cursor/cli-config.json`: `permissions.allow/deny` (p. ej. `Shell(ls)`) y `approvalMode`. En la máquina probada `approvalMode` es `"unrestricted"`, por eso **sin `--force` igual se ejecutó `echo hola > nuevo.txt`** (verificado). No se pudo comprobar qué hace un modo restrictivo en `-p` (no se tocó la config del usuario).
  - `--sandbox enabled|disabled`: con `enabled` una escritura fuera del workspace igual funcionó en este WSL (verificado), así que no se debe confiar en él.
- `system/init.permissionMode` siempre fue `"default"` (también en `--mode ask`): no refleja el modo real.

### Imágenes

No hay flag ni tipo de input para imágenes. Se puede pedir al agente que mire un archivo (`rojo.png` en el workspace): lo abre con `readToolCall` (resultado con `dataBlobId`, sin contenido) y respondió bien el color (verificado), pero es una lectura por herramienta, no un adjunto nativo. Para adjuntar desde el TUI: copiar la imagen al workspace y mencionar su ruta en el prompt.

### Interrumpir

No hay mensaje de control. Interrumpir = terminar el proceso (SIGINT/SIGTERM al `cursor-agent`); la sesión queda guardada hasta el último paso persistido. Sin verificar el estado exacto tras matar a medio turno.

### Cambiar de modelo y reanudar

- Modelo: `--model <id>` en cada invocación (también con `--resume`); `cursor-agent --list-models` (o `cursor-agent models`) lista. Soporta ids parametrizados `'claude-opus-4-8[context=1m,effort=high,fast=false]'`. `system/init.model` devuelve el nombre mostrado (`Auto`), no el id.
- Reanudar: `--resume <session_id>` (verificado). Lanzar un proceso nuevo por mensaje; cada uno emite su propio `init` con el mismo `session_id`.

### Modelos (`cursor-agent --list-models`, 269 líneas en esta cuenta; ids por familia)

La lista completa depende de la cuenta y cambia a menudo; leerla en caliente. Familias vistas con sus variantes de esfuerzo (`-low|-medium|-high|-xhigh|-max`), `-thinking-` y `-fast`:

- `auto` (default)
- Claude: `claude-opus-5-5-*`, `claude-opus-5-*`, `claude-opus-5-thinking-*`, `claude-opus-4-8-*`, `claude-opus-4-8-thinking-*`, `claude-sonnet-5-thinking-high|xhigh`, `claude-fable-5-*`, `claude-fable-5-1-*` (marcados "NO ZDR")
- GPT: `gpt-5.6-sol-*` (none..max, `-fast`), `gpt-5.6-luna-high`, `gpt-5.5-*` (none..extra-high, `-fast`), `gpt-5.3-codex-*`, `gpt-5.2`
- Cursor: `composer-2.5`, `composer-2.5-fast`, `cursor-grok-4.5-*`, `cursor-grok-4.6-*`
- xAI/Google/otros: `grok-4.7-*`, `gemini-3.7-flash-high`, `gemini-3.8-flash-*`, `gemini-4-argon-*`, `muse-wonder-1.0-*`

El TUI no debe codificar la lista: ejecutar `--list-models` y parsear `id - nombre` (la línea `auto - Auto (current, default)` marca el modelo actual).

### Mapeo Cursor → `Event`

| `Event` | Origen en Cursor | Notas |
|---|---|---|
| `Init {session_id, model, permission_mode}` | `system/init` | `permission_mode` poco fiable (siempre `default`); mostrar el modo que el TUI lanzó |
| `TextDelta` | `assistant` con `timestamp_ms` y sin `model_call_id` | `parent = None` |
| `AssistantText` | `assistant` completo (con `model_call_id`, o sin `timestamp_ms`) | reemplaza a los deltas del segmento; no pintar dos veces |
| `ToolUse {id,name,input}` | `tool_call` `started` | `id = call_id`; `name`: `shellToolCall→"Bash"`, `readToolCall→"Read"`, `editToolCall→"Edit"`, `globToolCall→"Glob"`, `task`/`collabAgent`/MCP o CallDynamic `Task`→`"Task"`, otro → clave sin `ToolCall`; `input = args` (para shell basta `{command}`; Task aplana `args`/`arguments`). El `call_id` contiene `\n`; usarlo opaco |
| `ToolResult {id,is_error,text}` | `tool_call` `completed` | `text`: shell → `stdout`+`stderr`; read → `content`; edit → `diffString`; glob → `files` unidos; `is_error` = `exitCode != 0` o `result` sin `success` |
| `TaskStarted` | `tool_call` `started` de Task | además del `ToolUse`. `task_id` = `args.task_id` o `call_id`; `tool_use_id` = `call_id`; `description` y `agent_type` (`subagent_type`) del args. Sin id o sin `description`: no se crea nodo |
| `TaskProgress` | `subAgentActivity` o `tool_call` `progress` de Task | `tokens` / `tool_uses` / `last_tool` si vienen; sin id no se emite |
| `TaskDone` | `tool_call` `completed` de Task | `status` del result o `completed`/`failed`; `summary` recortado. Sin id no se emite |
| `AssistantUsage` | no existe por mensaje | emitir una vez al final con el `usage` de `result` |
| `TurnResult` | `result` | `duration_ms`; `is_error`; `stop_reason = subtype`; `usage` ← `{input: inputTokens, cache_read: cacheReadTokens, cache_create: cacheWriteTokens, output: outputTokens}`; `cost_usd = 0`; `context_window = 0` (desconocido; si se quiere barra de contexto hay que inferirla del nombre del modelo, p. ej. "1M") |
| `Permission` | no existe en `-p` | usar modos al lanzar |
| `Ask` / `PlanDraft` | `askQuestionToolCall` (si el CLI lo expone); `interaction_query` `createPlanRequestQuery` → fases + borrador | AskQuestion puede no estar en el catálogo de tools de `-p` |
| `Reset` | no nativo; TUI intercepta `/clear` | olvida `--resume` |
| `RateLimit` | no existe | |
| `Status` | no existe | |
| `SlashCommands` | no existe | |
| `UserText` | `user` | eco del prompt; ignorar |
| descartar | `thinking` (razonamiento) | análogo a `thinking_delta` de Claude, que ya se descarta |

### Acciones del TUI sobre Cursor

| Acción | Cómo |
|---|---|
| Enviar mensaje | lanzar `cursor-agent -p ... --resume <sid> "<texto>"` (o por stdin); primer turno sin `--resume` |
| Interrumpir | matar el proceso |
| Aprobar | no aplicable; elegir `--force` o `--mode ask/plan` al lanzar |
| Cambiar modelo | `--model <id>` en el siguiente proceso |
| Reanudar | `--resume <session_id>` |

### Limitaciones Cursor

- Sin aprobaciones por turno, sin interrupción limpia, sin costo, ventana de contexto ni rate limits en el stream.
- `result.usage` es el agregado del turno (puede incluir varias llamadas al modelo): no sirve como "tamaño de contexto actual". En el fixture `inputTokens` ≈ 10k con `cacheReadTokens` ≈ 18k. Por eso el traductor cuenta las llamadas (1 + un lote por cada racha de `tool_call` iniciados) y emite la media de input/cache como estimación del contexto (tiende a quedar algo por debajo del real, porque el contexto crece dentro del turno).
- Se paga el arranque de un proceso en cada turno (turnos triviales tardaron 2-4 s en total).
- Salida de `shellToolCall.stdout` no es el stdout crudo en todos los casos (`ls -la` devolvió `644  a.txt  20B`, formato propio del CLI): no asumir contenido literal.
- La cuenta usada (`login`) no se puede cambiar en el TUI; usa `cursor-agent login`/`--api-key`/`CURSOR_API_KEY`.
