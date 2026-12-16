#!/usr/bin/env python3
"""Escribe el manifiesto `latest.json` que lee tauri-plugin-updater.

Uso: make-latest-json.py <version> <notas> <archivo.sig> <instalador> <repo> <salida.json>

`instalador` es solo el nombre del archivo: la URL apunta al asset de la release `v<version>` de `repo`.
Falla (código 1) si falta la firma o está vacía.
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

PLATFORM = "windows-x86_64"


def build_manifest(version: str, notes: str, signature: str, installer: str, repo: str, pub_date: str) -> dict:
    """Manifiesto con una sola plataforma (Windows x64, instalador NSIS)."""
    url = f"https://github.com/{repo}/releases/download/v{version}/{quote(installer)}"
    return {
        "version": version,
        "notes": notes,
        "pub_date": pub_date,
        "platforms": {PLATFORM: {"signature": signature, "url": url}},
    }


def main(argv: list[str]) -> int:
    if len(argv) != 7:
        print(__doc__, file=sys.stderr)
        return 2
    version, notes, sig_path, installer, repo, out = argv[1:]
    signature = Path(sig_path).read_text(encoding="utf-8").strip()
    if not signature:
        print(f"la firma {sig_path} está vacía", file=sys.stderr)
        return 1
    pub_date = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = build_manifest(version, notes, signature, installer, repo, pub_date)
    Path(out).write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
