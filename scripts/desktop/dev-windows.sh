#!/usr/bin/env bash
# Desarrollo con hot reload del escritorio en Windows: la ventana del exe dev carga la UI desde Vite en WSL (HMR de
# Svelte) y el núcleo Rust sigue vivo mientras cambia la UI, así que no se pierde la conexión con el puente.
#
# Uso: scripts/desktop/dev-windows.sh [--watch] [--port N] [--no-launch] [--stop]
#
#   (sin opciones)  levanta Vite si no está en marcha, compila el exe dev solo si cambió el Rust, lo copia al escritorio
#                   de Windows y lo lanza. Un cambio de UI se ve al instante, sin reiniciar nada.
#   --watch         se queda vigilando: si cambia el Rust recompila, reemplaza el exe dev y lo relanza solo.
#   --port N        puerto de Vite (por defecto uno libre; se conserva mientras Vite siga vivo).
#   --no-launch     prepara todo pero no abre la ventana.
#   --stop          detiene solo el Vite y el proceso dev lanzados por este script.
#
# Perfil dev: es un build de Tauri sin `custom-protocol`, que carga `devUrl` en lugar de la UI embebida, con otro
# identificador (me.wiwo.agent-team-desktop.dev) para convivir con la app instalada. La URL y el CSP de desarrollo se
# inyectan solo en este build con TAURI_CONFIG; `tauri.conf.json` y el build de producción no cambian.
# Nunca toca el servicio habitual: solo cierra el proceso `agent-team-desktop-dev`.
set -euo pipefail

export PATH="$HOME/.cargo/bin:$HOME/.local/mm/root/envs/tauri/bin:$PATH"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tauri_dir="$root/crates/desktop-tauri/src-tauri"
ui_dir="$root/crates/desktop-tauri/ui"
target=x86_64-pc-windows-msvc
exe_name=agent-team-desktop
dev_name=agent-team-desktop-dev
win_dir_wsl="${AGENT_DESKTOP_WIN_DIR:-/mnt/c/Users/auspo/Desktop/agent-desktop}"
win_dir_win="${AGENT_DESKTOP_WIN_DIR_WIN:-C:\\Users\\auspo\\Desktop\\agent-desktop}"
state="${TMPDIR:-/tmp}/atc-dev-$(id -u)"
mkdir -p "$state"

watch=0 launch=1 stop=0 port=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --watch) watch=1 ;;
    --no-launch) launch=0 ;;
    --stop) stop=1 ;;
    --port) port="${2:?falta el puerto}"; shift ;;
    *) echo "opción desconocida: $1" >&2; exit 2 ;;
  esac
  shift
done

ps_win() { powershell.exe -NoProfile -NonInteractive -Command "$1" | tr -d '\r'; }

stop_dev_process() { ps_win "Stop-Process -Name $dev_name -ErrorAction SilentlyContinue" >/dev/null 2>&1 || true; }

vite_alive() { [[ -f "$state/vite.pid" ]] && kill -0 "$(cat "$state/vite.pid")" 2>/dev/null; }

stop_vite() {
  if vite_alive; then kill "$(cat "$state/vite.pid")" 2>/dev/null || true; fi
  rm -f "$state/vite.pid" "$state/port"
}

if [[ "$stop" == 1 ]]; then
  stop_dev_process
  stop_vite
  echo "dev detenido (solo el proceso $dev_name y el Vite de este script)"
  exit 0
fi

for tool in cargo cargo-xwin pnpm python3 powershell.exe; do
  command -v "$tool" >/dev/null || { echo "falta $tool en el PATH" >&2; exit 1; }
done
[[ -d "$win_dir_wsl" ]] || { echo "no existe $win_dir_wsl (carpeta de Windows para el exe dev)" >&2; exit 1; }

free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }

# Vite: se reutiliza el propio si sigue vivo; nunca se mata uno ajeno.
if vite_alive && [[ -f "$state/port" ]]; then
  port="$(cat "$state/port")"
  echo "Vite ya en marcha en $port"
else
  rm -f "$state/vite.pid" "$state/port"
  port="${port:-$(free_port)}"
  (cd "$ui_dir" && nohup pnpm exec vite --host 127.0.0.1 --port "$port" --strictPort >"$state/vite.log" 2>&1 & echo $! >"$state/vite.pid")
  echo "$port" >"$state/port"
  for _ in $(seq 1 60); do
    curl -fs "http://127.0.0.1:$port/" >/dev/null 2>&1 && break
    kill -0 "$(cat "$state/vite.pid")" 2>/dev/null || { echo "Vite no arrancó; consulta $state/vite.log" >&2; exit 1; }
    sleep 0.5
  done
  echo "Vite en http://127.0.0.1:$port (log: $state/vite.log)"
fi

dev_origin="http://127.0.0.1:$port"

# Configuración solo del perfil dev: URL, CSP con el origen elegido, identificador y nombre propios.
dev_config() {
  python3 - "$tauri_dir/tauri.conf.json" "$port" <<'PY'
import json, sys
conf = json.load(open(sys.argv[1]))
port = sys.argv[2]
csp = conf["app"]["security"]["devCsp"].replace("http://localhost:5173", f"http://127.0.0.1:{port}").replace("ws://localhost:5173", f"ws://127.0.0.1:{port}")
print(json.dumps({
    "identifier": conf["identifier"] + ".dev",
    "productName": conf["productName"] + " (dev)",
    "build": {"devUrl": f"http://127.0.0.1:{port}"},
    "app": {"security": {"devCsp": csp}},
}))
PY
}

# Huella de lo que obliga a recompilar: Rust del escritorio y del núcleo, manifiestos y la URL dev elegida.
rust_hash() {
  {
    echo "$dev_origin"
    find "$tauri_dir/src" "$tauri_dir/capabilities" "$root/crates/core/src" "$root/crates/protocol/src" "$root/crates/client/src" \
      -type f \( -name '*.rs' -o -name '*.json' \) -print0 2>/dev/null | sort -z | xargs -0 sha256sum
    sha256sum "$tauri_dir/Cargo.toml" "$tauri_dir/tauri.conf.json" "$tauri_dir/build.rs" "$root/Cargo.lock"
  } | sha256sum | cut -d' ' -f1
}

built_exe="$root/target/$target/debug/$exe_name.exe"

build_if_needed() {
  local hash; hash="$(rust_hash)"
  if [[ -f "$state/rust.hash" && "$(cat "$state/rust.hash")" == "$hash" && -f "$built_exe" ]]; then
    echo "Rust sin cambios: no se recompila"
    return 1
  fi
  echo "Compilando el exe dev (sin custom-protocol)…"
  (cd "$tauri_dir" && TAURI_CONFIG="$(dev_config)" cargo xwin build --target "$target" --features webview --bin "$exe_name")
  echo "$hash" >"$state/rust.hash"
  return 0
}

# El perfil dev usa otro directorio de configuración: se le copia el desktop.json de la app instalada (distro y binario WSL).
seed_config() {
  local appdata; appdata="$(ps_win 'Write-Output $env:APPDATA')"
  [[ -n "$appdata" ]] || return 0
  local src="$appdata\\me.wiwo.agent-team-desktop\\desktop.json" dst_dir="$appdata\\me.wiwo.agent-team-desktop.dev"
  ps_win "if ((Test-Path '$src') -and -not (Test-Path '$dst_dir\\desktop.json')) { New-Item -ItemType Directory -Force '$dst_dir' | Out-Null; Copy-Item '$src' '$dst_dir\\desktop.json' }" >/dev/null 2>&1 || true
}

deploy_and_launch() {
  stop_dev_process
  sleep 1
  cp -f "$built_exe" "$win_dir_wsl/$dev_name.exe"
  echo "exe dev copiado a $win_dir_win\\$dev_name.exe"
  if [[ "$launch" == 1 ]]; then
    seed_config
    if ps_win "Start-Process '$win_dir_win\\$dev_name.exe'" >/dev/null 2>&1; then
      echo "ventana dev lanzada: los cambios de UI se recargan en caliente"
    else
      echo "no se pudo lanzar desde WSL (sin interoperabilidad con Windows): abre $win_dir_win\\$dev_name.exe a mano" >&2
    fi
  fi
}

changed=0
build_if_needed && changed=1
if [[ "$changed" == 1 || ! -f "$win_dir_wsl/$dev_name.exe" ]] || ! ps_win "(Get-Process -Name $dev_name -ErrorAction SilentlyContinue | Measure-Object).Count" | grep -qx '[1-9][0-9]*'; then
  deploy_and_launch
else
  echo "la ventana dev ya está abierta y al día"
fi

if [[ "$watch" == 1 ]]; then
  echo "Vigilando cambios de Rust (Ctrl+C para salir; Vite y la ventana dev siguen)…"
  while sleep 2; do
    if build_if_needed; then deploy_and_launch; fi
  done
fi
