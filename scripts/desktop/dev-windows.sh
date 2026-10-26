#!/usr/bin/env bash
# Modo desarrollo del escritorio en Windows con recarga en caliente (HMR), desde WSL.
#
# Uso: scripts/desktop/dev-windows.sh [--cdp[=PUERTO]] [--keep-exe] [--no-build] [--no-launch]
#
#   1. Arranca Vite en WSL (127.0.0.1:5173) si no corre ya.
#   2. Compila el exe "dev" (cargo-xwin, perfil dev, incremental) con tauri.dev.conf.json: carga la UI desde
#      http://localhost:5173 en vez de llevarla embebida. Si el Rust no cambió, cargo no recompila.
#   3. Lo copia a $AT_DEV_DEST (por defecto C:\Users\auspo\Desktop\agent-desktop\agent-team-desktop-dev.exe) y lo
#      lanza. Si el exe en ejecución es idéntico al compilado, no se toca: el cambio de UI llega por HMR.
#   4. Se queda en primer plano con Vite; Ctrl+C detiene lo que este script arrancó (Vite y el exe dev).
#
# Cambios en ui/src -> Vite los empuja al webview sin reiniciar el exe ni el puente. Si Vite tiene que recargar la
# página entera (p. ej. al editar un store), el estado de la interfaz se restaura desde localStorage y el núcleo
# vuelve a sincronizar (ver ui/README.md). Ctrl+Shift+R recarga a mano.
#
#   --cdp[=PUERTO]  abre el depurador remoto de WebView2 (127.0.0.1:9222 por defecto) para Playwright/DevTools.
#   --keep-exe      al salir no cierra el exe dev.
#   --no-build      no invoca cargo (usa el exe ya compilado).
#   --no-launch     prepara todo pero no lanza el exe.
#
# Entorno: AT_DEV_DEST (carpeta Windows vista desde WSL), CARGO_TARGET_DIR.
set -euo pipefail

export PATH="$HOME/.cargo/bin:$HOME/.local/mm/root/envs/tauri/bin:$PATH"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ui_dir="$root/crates/desktop-tauri/ui"
tauri_dir="$root/crates/desktop-tauri/src-tauri"
target=x86_64-pc-windows-msvc
port=5173 # fijo: lo comparten devUrl y devCsp de tauri.conf.json
dest="${AT_DEV_DEST:-/mnt/c/Users/auspo/Desktop/agent-desktop}"
exe_name=agent-team-desktop-dev
built="${CARGO_TARGET_DIR:-$root/target}/$target/debug/agent-team-desktop.exe"
vite_log="${TMPDIR:-/tmp}/at-dev-vite.log"

cdp=""
keep_exe=0
build=1
launch=1
for arg in "$@"; do
  case "$arg" in
    --cdp) cdp=9222 ;;
    --cdp=*) cdp="${arg#--cdp=}" ;;
    --keep-exe) keep_exe=1 ;;
    --no-build) build=0 ;;
    --no-launch) launch=0 ;;
    -h|--help) sed -n '2,24p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "argumento desconocido: $arg" >&2; exit 2 ;;
  esac
done
if [[ -n "$cdp" && ! "$cdp" =~ ^[0-9]{2,5}$ ]]; then
  echo "puerto de depuración inválido: $cdp" >&2
  exit 2
fi

for tool in cargo cargo-xwin pnpm curl powershell.exe wslpath; do
  command -v "$tool" >/dev/null || { echo "falta $tool en el PATH" >&2; exit 1; }
done
[[ -d "$dest" ]] || { echo "no existe la carpeta de destino $dest (AT_DEV_DEST)" >&2; exit 1; }

ps() { powershell.exe -NoProfile -NonInteractive -Command "$1" | tr -d '\r'; }
running() { [[ -n "$(ps "if (Get-Process -Name $exe_name -ErrorAction SilentlyContinue) { 'si' }")" ]]; }
vite_up() { curl -sf -o /dev/null "http://127.0.0.1:$port/@vite/client"; }

vite_pid=""
launched=0
cleanup() {
  [[ -n "$vite_pid" ]] && kill "$vite_pid" 2>/dev/null || true
  if [[ $launched -eq 1 && $keep_exe -eq 0 ]]; then
    ps "Stop-Process -Name $exe_name -Force -ErrorAction SilentlyContinue" >/dev/null || true
  fi
  return 0
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# 1. Vite
[[ -d "$ui_dir/node_modules" ]] || (cd "$ui_dir" && pnpm install --frozen-lockfile)
if vite_up; then
  echo "Vite ya corre en :$port; se reutiliza"
else
  (cd "$ui_dir" && exec pnpm dev --host 127.0.0.1 --port "$port" --strictPort) >"$vite_log" 2>&1 &
  vite_pid=$!
  for _ in $(seq 1 60); do
    vite_up && break
    kill -0 "$vite_pid" 2>/dev/null || { echo "Vite no arrancó; ver $vite_log" >&2; exit 1; }
    sleep 0.5
  done
  vite_up || { echo "Vite no responde en :$port; ver $vite_log" >&2; exit 1; }
  echo "Vite en http://127.0.0.1:$port (log: $vite_log)"
fi
# Windows alcanza el localhost de WSL2 por el reenvío de puertos; si el equipo lo tiene desactivado, falla aquí.
if ! ps "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://localhost:$port/@vite/client).StatusCode } catch { 'error' }" | grep -qx 200; then
  echo "Windows no alcanza http://localhost:$port (¿localhostForwarding desactivado en .wslconfig?)" >&2
  exit 1
fi

# 2. exe dev (incremental: sin cambios en el Rust, cargo no recompila)
if [[ $build -eq 1 ]]; then
  (cd "$tauri_dir" && TAURI_CONFIG="$(cat tauri.dev.conf.json)" CARGO_PROFILE_DEV_DEBUG=line-tables-only \
    cargo xwin build --target "$target" --features webview --bin agent-team-desktop)
fi
[[ -f "$built" ]] || { echo "no existe $built" >&2; exit 1; }

# 3. copiar y lanzar
dest_exe="$dest/$exe_name.exe"
if [[ -f "$dest_exe" ]] && cmp -s "$built" "$dest_exe"; then
  echo "exe dev sin cambios"
else
  if running; then
    echo "el Rust cambió: se reinicia el exe dev"
    ps "Stop-Process -Name $exe_name -Force; Start-Sleep -Milliseconds 500" >/dev/null
  fi
  cp -f "$built" "$dest_exe"
  echo "copiado a $dest_exe"
fi

# El exe dev tiene otro identificador (otra carpeta de datos y de WebView2): se le da la misma configuración local.
appdata="$(wslpath "$(ps 'Write-Output $env:APPDATA')")"
if [[ ! -f "$appdata/me.wiwo.agent-team-desktop.dev/desktop.json" && -f "$appdata/me.wiwo.agent-team-desktop/desktop.json" ]]; then
  mkdir -p "$appdata/me.wiwo.agent-team-desktop.dev"
  cp "$appdata/me.wiwo.agent-team-desktop/desktop.json" "$appdata/me.wiwo.agent-team-desktop.dev/desktop.json"
  echo "desktop.json copiado a la carpeta de datos del exe dev"
fi

if [[ $launch -eq 1 ]] && ! running; then
  env_cmd=""
  [[ -n "$cdp" ]] && env_cmd="\$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=$cdp'; "
  ps "${env_cmd}Start-Process -FilePath '$(wslpath -w "$dest_exe")'" >/dev/null
  launched=1
  echo "exe dev lanzado${cdp:+ (depurador remoto en 127.0.0.1:$cdp)}"
elif [[ $launch -eq 1 ]]; then
  echo "el exe dev ya estaba en ejecución: los cambios de UI llegan por HMR"
fi

# 4. mantener Vite
echo "Listo. Edita ui/src: el webview se actualiza solo. Ctrl+C para salir."
if [[ -n "$vite_pid" ]]; then
  wait "$vite_pid" || true
else
  while vite_up; do sleep 2; done
fi
