#!/usr/bin/env python3
"""Instalación local verificable; conserva una copia de cualquier archivo sustituido."""
import argparse
import hashlib
import json
from datetime import datetime, timezone
import os
import re
from pathlib import Path
import shutil
import shlex
import tempfile

BINARIES = ("agent-team-claude", "agent-team-desktop", "agent-team-plugin-host")


def install(source, destination, executable=False):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
        shutil.copy2(destination, destination.with_name(f"{destination.name}.{stamp}.bak"))
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as target:
        temporary = Path(target.name)
        try:
            with source.open("rb") as content:
                shutil.copyfileobj(content, target)
            target.flush()
            os.fsync(target.fileno())
            os.chmod(temporary, 0o755 if executable else 0o644)
            os.replace(temporary, destination)
        finally:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prefix", type=Path, default=Path.home() / ".local")
    parser.add_argument("--bin-dir", type=Path, default=Path("target/release"))
    parser.add_argument("--service-dir", type=Path,
                        help="servicio separado para convivir con una instalación anterior")
    parser.add_argument("--state-home", type=Path,
                        help="estado de clientes separado; importa solo el catálogo de proyectos al instalar por primera vez")
    parser.add_argument("--applications-dir", type=Path,
                        help="directorio del menú de aplicaciones; por defecto dentro del prefijo")
    parser.add_argument("--desktop-id", default="agent-team")
    parser.add_argument("--desktop-name", default="Agent Team")
    parser.add_argument("--runtime-lib-dir", type=Path,
                        help="carpeta de bibliotecas locales del sistema, si hacen falta para X11")
    parser.add_argument("--opengl-driver", choices=("system", "d3d12"), default="system",
                        help="D3D12 solo para instalaciones WSL donde se haya verificado aceleración real")
    parser.add_argument("--verification-dir", type=Path,
                        help="incluye los cuatro informes finales comprobando su correspondencia con el ejecutable")
    parser.add_argument("--with-example-plugins", action="store_true",
                        help="instala los dos paquetes compilados como ejemplos, sin habilitarlos")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", args.desktop_id):
        parser.error("--desktop-id debe contener solo letras, números, guion o guion bajo")
    if not args.desktop_name.strip() or any(c in args.desktop_name for c in "\n\r\x00"):
        parser.error("--desktop-name inválido")
    root = Path(__file__).resolve().parent.parent
    binary_dir = args.bin_dir.resolve()
    prefix = args.prefix.resolve()
    sources = []
    if args.runtime_lib_dir:
        sources = list(args.runtime_lib_dir.glob("libxkbcommon-x11.so*"))
        if not sources:
            parser.error("--runtime-lib-dir no contiene libxkbcommon-x11")
    for binary in BINARIES:
        if not (binary_dir / binary).is_file():
            parser.error(f"falta {binary_dir / binary}; compila los tres binarios antes de instalar")
    reports = []
    if args.verification_dir:
        digest = hashlib.sha256((binary_dir / "agent-team-desktop").read_bytes()).hexdigest()
        for name in ("final-gpu-idle.json", "final-gpu-render.json",
                     "final-software-idle.json", "final-plugins-idle.json"):
            source = args.verification_dir / name
            if not source.is_file() or source.stat().st_size > 1024 * 1024:
                parser.error(f"informe ausente o demasiado grande: {source}")
            try:
                report = json.loads(source.read_text())
            except (OSError, ValueError) as error:
                parser.error(f"informe inválido {source}: {error}")
            if not isinstance(report, dict) or (name.endswith("idle.json") and report.get("gui_sha256") != digest):
                parser.error(f"informe incompatible con el ejecutable: {source}")
            reports.append((source, prefix / "share/doc/agent-team/verification" / name))
    examples = []
    if args.with_example_plugins:
        for name in ("animated-metrics", "send-message"):
            source = root / "plugins/examples" / name
            manifest = json.loads((source / "plugin.json").read_text())
            for resource in ["plugin.json", manifest["wasm"], manifest["visual"], *manifest.get("resources", [])]:
                file = (source / resource).resolve()
                if not file.is_relative_to(source.resolve()) or not file.is_file():
                    parser.error(f"recurso del ejemplo ausente o inválido: {resource}; ejecuta scripts/build_plugins.sh")
                examples.append((file, prefix / "share/agent-team/plugins" / name / resource))
    for binary in BINARIES:
        name = "agent-team-desktop.bin" if binary == "agent-team-desktop" else binary
        install(binary_dir / binary, prefix / "bin" / name, executable=True)
    libraries = prefix / "lib/agent-team"
    for source in sources:
        install(source, libraries / source.name)
    for source, destination in examples:
        install(source, destination)
    for source, destination in reports:
        install(source, destination)
    if args.state_home:
        old_state = Path(os.environ.get("XDG_STATE_HOME", str(Path.home() / ".local/state")))
        previous_projects = old_state / "agent-team-claude/projects.toml"
        new_projects = args.state_home.resolve() / "agent-team-claude/projects.toml"
        if previous_projects.is_file() and not new_projects.exists():
            install(previous_projects, new_projects)
            new_projects.chmod(0o600)
    install(root / "docs/desktop-parity.md", prefix / "share/doc/agent-team/desktop-parity.md")
    install(root / "plugins/README.md", prefix / "share/doc/agent-team/plugins.md")
    install(root / "assets/agent-team.svg", prefix / "share/icons/hicolor/scalable/apps/agent-team.svg")
    executable = str(prefix / "bin/agent-team-desktop")
    # Exec en archivos desktop no se interpreta como shell; escapa sus caracteres reservados.
    executable = executable.replace("\\", "\\\\").replace('"', '\\"').replace("`", "\\`").replace("$", "\\$").replace("%", "%%")
    content = (
        f"[Desktop Entry]\nType=Application\nName={args.desktop_name}\n"
        "Comment=Sesiones compartidas con Claude, Codex y Cursor\n"
        f'Exec="{executable}"\nIcon={prefix / "share/icons/hicolor/scalable/apps/agent-team.svg"}\nTerminal=false\n'
        "Categories=Development;\nStartupNotify=true\n"
    )
    with tempfile.TemporaryDirectory(prefix="agent-team-install-") as temporary:
        launcher = Path(temporary) / "launcher"
        service_env = (f"export AGENT_TEAM_SERVICE_DIR={shlex.quote(str(args.service_dir.resolve()))}\n"
                       if args.service_dir else "")
        state_env = (f"export XDG_STATE_HOME={shlex.quote(str(args.state_home.resolve()))}\n"
                     if args.state_home else "")
        graphics_env = ("export MESA_LOADER_DRIVER_OVERRIDE=d3d12\nexport GALLIUM_DRIVER=d3d12\n"
                        if args.opengl_driver == "d3d12" else "")
        launcher_environment = ("#!/bin/sh\n"
            f"export LD_LIBRARY_PATH={shlex.quote(str(libraries))}${{LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}}\n"
            + service_env + state_env + graphics_env)
        for name, executable_name in (("agent-team-desktop", "agent-team-desktop.bin"),
                                      ("agent-team-desktop-tui", "agent-team-claude")):
            launcher.write_text(launcher_environment +
                f"exec {shlex.quote(str(prefix / 'bin' / executable_name))} \"$@\"\n")
            install(launcher, prefix / "bin" / name, executable=True)
        desktop = Path(temporary) / "agent-team.desktop"
        desktop.write_text(content)
        applications = args.applications_dir.resolve() if args.applications_dir else prefix / "share/applications"
        install(desktop, applications / f"{args.desktop_id}.desktop")
    print(f"Instalado en {prefix}. Cerrar la ventana conserva las sesiones del servicio.")


if __name__ == "__main__":
    main()
