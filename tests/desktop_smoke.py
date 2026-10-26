#!/usr/bin/env python3
"""Arranca la GUI real con agentes de prueba y captura sin tocar datos del usuario."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import shutil
import tempfile
from sessions_e2e import Service


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/debug"))
    parser.add_argument("--output", type=Path, default=Path("target/desktop-checks"))
    parser.add_argument("--backend", choices=("wayland", "x11"), default="wayland")
    parser.add_argument("--scale", default="1")
    parser.add_argument("--software", action="store_true")
    parser.add_argument("--plugins", action="store_true")
    parser.add_argument("--safe-mode", action="store_true")
    parser.add_argument("--corrupt-plugin", action="store_true")
    parser.add_argument("--view", choices=("chat", "appearance", "settings", "missions"), default="chat")
    args = parser.parse_args()
    binaries = args.bin_dir.resolve()
    args.output.mkdir(parents=True, exist_ok=True)
    target = args.output.resolve() / f"{args.backend}-{args.scale}-{'software' if args.software else 'gpu'}{'-plugins' if args.plugins else ''}{'-safe' if args.safe_mode else ''}-{args.view}.png"
    with tempfile.TemporaryDirectory(prefix="agent-team-desktop-") as tmp:
        root = Path(tmp)
        service = Service(binaries / "agent-team-claude", root)
        if args.plugins:
            plugin_root = root / "config/agent-team-claude/plugins"
            plugin_root.mkdir(parents=True)
            grants = {}
            for source in (Path(__file__).resolve().parent.parent / "plugins/examples").iterdir():
                manifest = json.loads((source / "plugin.json").read_text())
                destination = plugin_root / manifest["id"]
                destination.mkdir()
                for resource in ["plugin.json", manifest["wasm"], manifest["visual"], *manifest.get("resources", [])]:
                    target_resource = destination / resource
                    target_resource.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(source / resource, target_resource)
                grants[manifest["id"]] = {"enabled": True, "visual_trusted": True, "capabilities": manifest["capabilities"]}
            (plugin_root / "enabled.json").write_text(json.dumps({"version": 1, "plugins": grants}))
        if args.corrupt_plugin:
            broken = root / "config/agent-team-claude/plugins/broken"
            broken.mkdir(parents=True, exist_ok=True)
            (broken / "plugin.json").write_text("{invalid")
        service.cli("start")
        try:
            created = service.command("create", {
                "agent": "claude", "cwd": str(root), "config": str(service.profile),
                "resume": None, "options": None,
            })
            ident = created["ok"]["session"]
            service.command("send", {"session": ident, "text": "Describe un plan", "attachments": []})
            service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
            env = dict(service.env, SLINT_SCALE_FACTOR=args.scale)
            env["WINIT_UNIX_BACKEND"] = args.backend
            if args.backend == "x11":
                env.pop("WAYLAND_DISPLAY", None)
            command = [str(binaries / "agent-team-desktop"),
                       "--config", str(service.profile), "--screenshot", str(target), "--screenshot-view", args.view]
            if not args.plugins or args.safe_mode:
                command.append("--safe-mode")
            if args.software:
                command.append("--software")
            result = subprocess.run(command, env=env, cwd=root, capture_output=True,
                                    text=True, timeout=60)
            if result.returncode:
                raise RuntimeError(f"GUI terminó con {result.returncode}: {result.stderr[-5000:]}")
            assert target.is_file() and target.stat().st_size > 1000, "no se generó captura"
            assert service.snapshot(ident)["summary"]["status"] == "idle", "cerrar GUI alteró la sesión"
            print(f"PASS: GUI {args.backend}, escala {args.scale}, captura {target}")
        finally:
            service.cli("stop")


if __name__ == "__main__":
    main()
