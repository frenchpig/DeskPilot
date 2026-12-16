#!/usr/bin/env bash
# Compila el escritorio Tauri para Windows (instalador NSIS) desde WSL con cargo-xwin.
#
# Uso: scripts/desktop/build-windows.sh [--debug] [-- <args extra de cargo tauri build>]
#
# Requisitos (sin sudo): rustup con el target x86_64-pc-windows-msvc, cargo-xwin y tauri-cli en
# ~/.cargo/bin, y clang/lld/llvm-rc/makensis en el entorno micromamba "tauri".
# Compila también el servicio nativo (agent-team-claude.exe) y lo empaqueta como sidecar; el
# instalador es autosuficiente: sin WSL, y con el bootstrapper de WebView2 incluido.
# Si la UI no está compilada (crates/desktop-tauri/ui/dist) usa una página mínima temporal en lugar
# de la real; nunca se escribe en la carpeta de la UI.
#
# Auto-actualización: el instalador se firma (bundle.createUpdaterArtifacts) con la clave de
# DESKPILOT_SIGNING_KEY (por defecto ~/.tauri/deskpilot.key, fuera del repo) y el script deja junto al
# instalador el `.sig` y el manifiesto `latest.json`. La contraseña de la clave se toma de
# TAURI_SIGNING_PRIVATE_KEY_PASSWORD o, si no está definida, de `<clave>.pass`; nunca se imprime.
# Notas de la versión para latest.json: DESKPILOT_RELEASE_NOTES (por defecto «DeskPilot <versión>»).
# Subirlo todo a GitHub: scripts/desktop/publish-release.sh.
set -euo pipefail

export PATH="$HOME/.cargo/bin:$HOME/.local/mm/root/envs/tauri/bin:$PATH"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
here="$root/scripts/desktop"
# shellcheck source=release-config.sh
source "$here/release-config.sh"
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

profile=release
for arg in "${args[@]}"; do [[ "$arg" == "--debug" ]] && profile=debug; done

# El servicio nativo viaja dentro del instalador como sidecar (`bundle.externalBin`): Tauri exige
# el archivo con el sufijo del target y lo instala junto al escritorio sin sufijo.
service_args=(xwin build --target "$target" -p agent-team-claude)
[[ "$profile" == "release" ]] && service_args+=(--release)
(cd "$root" && cargo "${service_args[@]}")
mkdir -p "$tauri_dir/binaries"
cp -f "$root/target/$target/$profile/agent-team-claude.exe" "$tauri_dir/binaries/agent-team-claude-$target.exe"

# Firma del instalador: la clave viaja por entorno (contenido) y su contraseña tampoco toca el repo ni los logs.
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
  [[ -f "$DESKPILOT_SIGNING_KEY" ]] || { echo "falta la clave de firma $DESKPILOT_SIGNING_KEY (ver docs/desktop.md, «Auto-actualización»)" >&2; exit 1; }
  TAURI_SIGNING_PRIVATE_KEY="$(<"$DESKPILOT_SIGNING_KEY")"
fi
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+set}" && -f "$DESKPILOT_SIGNING_KEY.pass" ]]; then
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(<"$DESKPILOT_SIGNING_KEY.pass")"
fi
export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD-}"

stub=""
cleanup() { [[ -n "$stub" ]] && rm -rf "$stub"; return 0; }
trap cleanup EXIT

if [[ ! -f "$ui_dist/index.html" ]]; then
  stub="$(mktemp -d)"
  printf '<!doctype html><meta charset="utf-8"><title>DeskPilot</title><body>UI pendiente de compilar</body>\n' >"$stub/index.html"
  args+=(--config "{\"build\":{\"frontendDist\":\"$stub\"}}")
  echo "aviso: no existe $ui_dist; se usa una página mínima de prueba" >&2
fi

cd "$tauri_dir"
cargo tauri build "${args[@]}" "$@"

# Manifiesto del updater junto al instalador: versión de tauri.conf.json, firma del `.sig` y URL del asset.
bundle_dir="$root/target/$target/$profile/bundle/nsis"
version="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$tauri_dir/tauri.conf.json")"
installer="$(basename "$(ls -1 "$bundle_dir/"*"_${version}_"*"-setup.exe" | head -n 1)")"
[[ -f "$bundle_dir/$installer.sig" ]] || { echo "falta la firma $installer.sig: ¿createUpdaterArtifacts está activo?" >&2; exit 1; }
python3 -I "$here/make-latest-json.py" "$version" "${DESKPILOT_RELEASE_NOTES:-DeskPilot $version}" "$bundle_dir/$installer.sig" "$installer" "$DESKPILOT_RELEASES_REPO" "$bundle_dir/latest.json"

echo "servicio: $tauri_dir/binaries/agent-team-claude-$target.exe"
echo "exe:      $root/target/$target/$profile/agent-team-desktop.exe"
echo "instalador: $bundle_dir/$installer (+ .sig y latest.json)"
