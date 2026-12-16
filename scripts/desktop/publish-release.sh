#!/usr/bin/env bash
# Publica en GitHub la versión que dejó scripts/desktop/build-windows.sh (release, no --debug):
# crea la release `v<versión>` en DESKPILOT_RELEASES_REPO con el instalador, su `.sig` y `latest.json`.
# El updater de las apps instaladas lee `latest.json` de la última release.
#
# Uso: scripts/desktop/publish-release.sh
#
# La versión sale de tauri.conf.json; sube antes la versión (tauri.conf.json y Cargo.toml) y reconstruye.
# Si la release ya existe, falla sin tocarla (no reescribe versiones publicadas). Necesita `gh` con la
# cuenta DESKPILOT_GH_ACCOUNT; el script la activa si hace falta. Notas: DESKPILOT_RELEASE_NOTES.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=release-config.sh
source "$root/scripts/desktop/release-config.sh"

target=x86_64-pc-windows-msvc
bundle_dir="$root/target/$target/release/bundle/nsis"
version="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$root/crates/desktop-tauri/src-tauri/tauri.conf.json")"
tag="v$version"
installer="$(ls -1 "$bundle_dir/"*"_${version}_"*"-setup.exe" 2>/dev/null | head -n 1 || true)"

[[ -n "$installer" ]] || { echo "no hay instalador $version en $bundle_dir: ejecuta scripts/desktop/build-windows.sh" >&2; exit 1; }
for file in "$installer.sig" "$bundle_dir/latest.json"; do
  [[ -f "$file" ]] || { echo "falta $file: reconstruye con scripts/desktop/build-windows.sh" >&2; exit 1; }
done
grep -q "/releases/download/$tag/" "$bundle_dir/latest.json" || { echo "latest.json no corresponde a $tag: reconstruye" >&2; exit 1; }

active="$(gh api user --jq .login 2>/dev/null || true)"
[[ "$active" == "$DESKPILOT_GH_ACCOUNT" ]] || gh auth switch -u "$DESKPILOT_GH_ACCOUNT"

if gh release view "$tag" --repo "$DESKPILOT_RELEASES_REPO" >/dev/null 2>&1; then
  echo "la release $tag ya existe en $DESKPILOT_RELEASES_REPO: sube la versión y reconstruye" >&2
  exit 1
fi

gh release create "$tag" "$installer" "$installer.sig" "$bundle_dir/latest.json" \
  --repo "$DESKPILOT_RELEASES_REPO" --title "DeskPilot $version" --notes "${DESKPILOT_RELEASE_NOTES:-DeskPilot $version}"
echo "publicada $tag en https://github.com/$DESKPILOT_RELEASES_REPO/releases/tag/$tag"
