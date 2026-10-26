#!/usr/bin/env python3
"""Mide GUI + servicio con dos sesiones en reposo; excluye los proveedores."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import time
from sessions_e2e import Service


def usage(pid):
    fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    return ((int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK"),
            int(fields[21]) * os.sysconf("SC_PAGE_SIZE"))


def memory_detail(pid):
    fields = {}
    for line in Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines()[1:]:
        key, value = line.split(":", 1)
        if key in ("Rss", "Pss", "Anonymous", "Private_Dirty", "Shared_Clean"):
            fields[key + "_mib"] = round(int(value.split()[0]) / 1024, 3)
    return fields


def prepare_plugins(root):
    """Instala exclusivamente los dos paquetes de prueba en el HOME temporal."""
    destination = root / "config/agent-team-claude/plugins"
    destination.mkdir(parents=True)
    grants = {}
    examples = Path(__file__).resolve().parent.parent / "plugins/examples"
    for name in ("animated-metrics", "send-message"):
        source = examples / name
        manifest = json.loads((source / "plugin.json").read_text())
        package = destination / manifest["id"]
        for resource in ["plugin.json", manifest["wasm"], manifest["visual"], *manifest.get("resources", [])]:
            target = package / resource
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / resource, target)
        grants[manifest["id"]] = {"enabled": True, "visual_trusted": True, "capabilities": manifest["capabilities"]}
    (destination / "enabled.json").write_text(json.dumps({"version": 1, "plugins": grants}))


def auxiliary_pids(gui_pid):
    """Los auxiliares son hijos de los hilos que los lanzan, no necesariamente del principal."""
    result = set()
    for path in Path(f"/proc/{gui_pid}/task").glob("*/children"):
        for pid in path.read_text().split():
            executable = Path(f"/proc/{pid}/exe")
            if executable.exists() and executable.resolve().name == "agent-team-plugin-host":
                result.add(int(pid))
    return sorted(result)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bin-dir", type=Path, default=Path("target/release"))
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--warmup", type=float, default=5,
                        help="segundos de arranque excluidos de la medición de reposo")
    parser.add_argument("--software", action="store_true")
    parser.add_argument("--plugins", action="store_true",
                        help="medición separada con ambos ejemplos y sus auxiliares; sin metas de reposo base")
    parser.add_argument("--output", type=Path, help="archivo JSON nuevo para conservar la medición de reposo")
    parser.add_argument("--render-metrics", type=Path,
                        help="archivo nuevo para medir frames y entrada sintética con el renderer GPU")
    args = parser.parse_args()
    if args.seconds <= 0:
        parser.error("--seconds debe ser positivo")
    if args.warmup < 0:
        parser.error("--warmup no puede ser negativo")
    binaries = args.bin_dir.resolve()
    gui = binaries / "agent-team-desktop"
    gui_digest = hashlib.sha256(gui.read_bytes()).hexdigest()
    with tempfile.TemporaryDirectory(prefix="agent-team-benchmark-") as temporary:
        root = Path(temporary)
        service = Service(binaries / "agent-team-claude", root)
        if args.plugins:
            prepare_plugins(root)
        service.cli("start")
        process = None
        try:
            for index in range(2):
                project = root / str(index)
                project.mkdir()
                value = service.command("create", {"agent": "claude", "cwd": str(project),
                    "config": str(service.profile), "resume": None, "options": None})
                ident = value["ok"]["session"]
                service.wait(lambda: service.snapshot(ident)["summary"]["status"] == "idle")
            command = [str(gui), "--config", str(service.profile)]
            if not args.plugins:
                command.append("--safe-mode")
            if args.software:
                command.append("--software")
            process = subprocess.Popen(command, cwd=root, env=service.env,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
            time.sleep(args.warmup)
            if process.poll() is not None:
                raise RuntimeError(process.stderr.read())
            service_pid = service.call("status")["pid"]
            pids = [process.pid, service_pid]
            auxiliaries = auxiliary_pids(process.pid) if args.plugins else []
            if args.plugins and len(auxiliaries) != 2:
                raise AssertionError(f"se esperaban dos auxiliares WASM activos; encontrados {auxiliaries}")
            pids.extend(auxiliaries)
            start = time.monotonic()
            initial_cpu = sum(usage(pid)[0] for pid in pids)
            peak = 0
            while time.monotonic() - start < args.seconds:
                if process.poll() is not None:
                    raise RuntimeError(process.stderr.read())
                peak = max(peak, sum(usage(pid)[1] for pid in pids))
                time.sleep(min(0.25, args.seconds))
            duration = time.monotonic() - start
            cpu = 100 * (sum(usage(pid)[0] for pid in pids) - initial_cpu) / duration
            if hashlib.sha256(gui.read_bytes()).hexdigest() != gui_digest:
                raise RuntimeError("el ejecutable cambió durante la medición")
            report = {
                "kernel": platform.release(), "duration_s": round(duration, 3),
                "warmup_s": args.warmup,
                "logical_cpus": os.cpu_count(), "system_load_average": os.getloadavg(),
                "runtime_options": {name: os.environ.get(name) for name in (
                    "SLINT_SCALE_FACTOR", "MESA_LOADER_DRIVER_OVERRIDE", "GALLIUM_DRIVER",
                    "MALLOC_ARENA_MAX", "MALLOC_MMAP_THRESHOLD_", "MALLOC_TRIM_THRESHOLD_",
                    "LD_PRELOAD", "MALLOC_CONF", "TCMALLOC_MAX_TOTAL_THREAD_CACHE_BYTES",
                    "TCMALLOC_RELEASE_RATE", "TCMALLOC_AGGRESSIVE_DECOMMIT")},
                "renderer": "software" if args.software else "femtovg",
                "processes": "GUI + servicio + auxiliares de plugins; proveedores excluidos" if args.plugins else "GUI + servicio; dos proveedores simulados excluidos",
                "plugins": args.plugins,
                "cpu_percent": round(cpu, 3), "peak_rss_mib": round(peak / 1024 ** 2, 3),
                "cpu_target_pass": None if args.plugins else cpu < 1,
                "rss_target_pass": None if args.plugins else peak < 200 * 1024 ** 2,
                "gui_sha256": gui_digest,
                "gui_memory": memory_detail(process.pid),
                "service_memory": memory_detail(service_pid),
                "plugin_memory": [memory_detail(pid) for pid in auxiliaries],
            }
            if args.output:
                args.output.parent.mkdir(parents=True, exist_ok=True)
                with args.output.open("x") as artifact:
                    json.dump(report, artifact, ensure_ascii=False, indent=2)
            print(json.dumps(report, ensure_ascii=False))
            if args.render_metrics:
                process.terminate()
                process.wait(timeout=10)
                target = args.render_metrics.resolve()
                target.parent.mkdir(parents=True, exist_ok=True)
                measurement = [str(gui), "--config", str(service.profile),
                               "--measure-render", str(target)]
                if not args.plugins:
                    measurement.append("--safe-mode")
                if args.software:
                    measurement.append("--software")
                measured = subprocess.run(measurement, cwd=root, env=service.env, capture_output=True,
                                          text=True, timeout=90)
                if measured.returncode:
                    raise RuntimeError(measured.stderr[-5000:])
                if hashlib.sha256(gui.read_bytes()).hexdigest() != gui_digest:
                    raise RuntimeError("el ejecutable cambió durante la medición de renderizado")
                print(target.read_text())
        finally:
            if process is not None and process.poll() is None:
                process.terminate()
                process.wait(timeout=10)
            service.cli("stop")


if __name__ == "__main__":
    main()
