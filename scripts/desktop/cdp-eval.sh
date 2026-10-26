#!/usr/bin/env bash
# Evalúa una expresión de JavaScript en el webview de Windows y escribe el resultado como JSON.
#
# Uso: scripts/desktop/cdp-eval.sh '<expresión>' [puerto]
#
# Requiere el exe dev lanzado con `dev-windows.sh --cdp` (depurador remoto de WebView2, 127.0.0.1:9222 en Windows).
# WSL2 en modo NAT no alcanza ese puerto, así que el cliente de CDP corre en PowerShell de Windows. Las instrucciones
# van en una sola línea porque `powershell -Command -` no encadena bien los bloques de varias líneas leídos de stdin.
set -euo pipefail

expr="${1:?uso: cdp-eval.sh '<expresión>' [puerto]}"
port="${2:-9222}"
[[ "$port" =~ ^[0-9]{2,5}$ ]] || { echo "puerto inválido: $port" >&2; exit 2; }
quoted="${expr//\'/\'\'}"

powershell.exe -NoProfile -NonInteractive -Command - <<PS | tr -d '\r'
\$ErrorActionPreference = 'Stop'
\$expr = '$quoted'
\$page = Invoke-RestMethod "http://127.0.0.1:$port/json" | Where-Object { \$_.type -eq 'page' } | Select-Object -First 1
if (-not \$page) { throw 'no hay ninguna página en el depurador' }
\$ws = New-Object System.Net.WebSockets.ClientWebSocket
\$none = [Threading.CancellationToken]::None
\$ws.ConnectAsync([Uri]\$page.webSocketDebuggerUrl, \$none).Wait()
\$call = @{ id = 1; method = 'Runtime.evaluate'; params = @{ expression = \$expr; returnByValue = \$true; awaitPromise = \$true } } | ConvertTo-Json -Depth 6 -Compress
\$ws.SendAsync([ArraySegment[byte]][Text.Encoding]::UTF8.GetBytes(\$call), 'Text', \$true, \$none).Wait()
\$buffer = New-Object byte[] 65536; \$text = ''
do { \$got = \$ws.ReceiveAsync([ArraySegment[byte]]\$buffer, \$none).Result; \$text += [Text.Encoding]::UTF8.GetString(\$buffer, 0, \$got.Count) } until (\$got.EndOfMessage)
\$msg = \$text | ConvertFrom-Json
if (\$msg.result.exceptionDetails) { throw (\$msg.result.exceptionDetails | ConvertTo-Json -Depth 5 -Compress) }
\$msg.result.result.value | ConvertTo-Json -Depth 8 -Compress
PS
