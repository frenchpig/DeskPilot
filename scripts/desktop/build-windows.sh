#!/usr/bin/env bash
# Compila el escritorio Tauri para Windows (instalador NSIS) desde WSL con cargo-xwin.
#
# Uso: scripts/desktop/build-windows.sh [--debug] [-- <args extra de cargo tauri build>]
#
# Requisitos (sin sudo): rustup con el target x86_64-pc-windows-msvc, cargo-xwin y tauri-cli en
# ~/.cargo/bin, y clang/lld/llvm-rc/makensis en el entorno micromamba "tauri".
# Si la UI no está compilada (crates/desktop-tauri/ui/dist) usa una página mínima temporal en lugar
# de la real; nunca se escribe en la carpeta de la UI.
set -euo pipefail

export PATH="$HOME/.cargo/bin:$HOME/.local/mm/root/envs/tauri/bin:$PATH"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tauri_dir="$root/crates/desktop-tauri/src-tauri"
ui_dist="$root/crates/desktop-tauri/ui/dist"
target=x86_64-pc-windows-msvc

for tool in cargo cargo-xwin cargo-tauri makensis llvm-rc; do
  command -v "$tool" >/dev/null || { echo "falta $tool en el PATH" >&2; exit 1; }
done

args=(--runner cargo-xwin --target "$target" --bundles nsis)
if [[ "${1:-}" == "--debug" ]]; then
  args+=(--debug)
  shift
fi
[[ "${1:-}" == "--" ]] && shift

stub=""
cleanup() { [[ -n "$stub" ]] && rm -rf "$stub"; return 0; }
trap cleanup EXIT

if [[ ! -f "$ui_dist/index.html" ]]; then
  stub="$(mktemp -d)"
  printf '<!doctype html><meta charset="utf-8"><title>Agent Team</title><body>UI pendiente de compilar</body>\n' >"$stub/index.html"
  args+=(--config "{\"build\":{\"frontendDist\":\"$stub\"}}")
  echo "aviso: no existe $ui_dist; se usa una página mínima de prueba" >&2
fi

cd "$tauri_dir"
cargo tauri build "${args[@]}" "$@"

profile=release
for arg in "${args[@]}"; do [[ "$arg" == "--debug" ]] && profile=debug; done
echo "exe:       $root/target/$target/$profile/agent-team-desktop.exe"
echo "instalador: $root/target/$target/$profile/bundle/nsis/"
