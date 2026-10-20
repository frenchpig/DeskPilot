#!/usr/bin/python3
"""Proveedor determinista para probar los tres protocolos sin credenciales ni red."""
import json
import sys
from pathlib import Path


def emit(value):
    print(json.dumps(value), flush=True)


def answer(prompt):
    """Simula reparto, planes, consolidación, ejecución y revisión."""
    if "ETAPA: repartir" in prompt:
        return {"assignments": [{"member_id": m, "instruction": f"plan {m}"} for m in ("a", "b", "c")]}
    if "Alinea contratos, orden" in prompt:
        return {"plan": "API, cliente y centro compatibles; verificar cada resultado.",
                "revisions": [],
                "tasks": [{"id": m, "member_id": m, "instruction": f"implementar {m}",
                           "dependencies": ["a"] if m == "b" else []} for m in ("a", "b", "c")]}
    if "Verifica evidencias de pruebas" in prompt:
        if Path("bad-review").exists() and "Reintento explícito" not in prompt:
            return "esto no es JSON"
        return {"complete": True, "report": "Tres proyectos implementados y comprobados."}
    if "Implementa y ejecuta pruebas pertinentes." in prompt:
        if Path("fail").exists():
            return {"complete": False, "summary": "contrato incompatible: requiere conciliación"}
        Path("result.txt").write_text("implementado y probado\n")
        return {"complete": True, "summary": "result.txt creado; contenido comprobado; contrato compatible."}
    return "Plan: crear result.txt, comprobar contenido y contrato; sin modificaciones durante planificación."


def text(prompt):
    value = answer(prompt)
    return value if isinstance(value, str) else json.dumps(value)


if "app-server" in sys.argv:
    for line in sys.stdin:
        value = json.loads(line)
        method = value.get("method")
        ident = value.get("id")
        if method == "initialize":
            emit({"id": ident, "result": {}})
        elif method in ("thread/start", "thread/resume"):
            emit({"id": ident, "result": {"thread": {"id": "test-codex"}, "model": "test", "approvalPolicy": "never"}})
        elif method == "model/list":
            emit({"id": ident, "result": {"data": []}})
        elif method == "turn/start":
            prompt = "\n".join(p.get("text", "") for p in value["params"]["input"])
            emit({"id": ident, "result": {"turn": {"id": "turn"}}})
            emit({"method": "item/completed", "params": {"item": {"type": "agentMessage", "id": "message", "text": text(prompt)}}})
            emit({"method": "turn/completed", "params": {"turn": {"id": "turn", "status": "completed", "error": None}}})
elif "--input-format" in sys.argv:
    pending = None
    for line in sys.stdin:
        value = json.loads(line)
        if value.get("type") == "control_request":
            emit({"type": "control_response", "response": {"subtype": "success", "request_id": value["request_id"], "response": {}}})
        elif value.get("type") == "user":
            emit({"type": "system", "subtype": "init", "session_id": "test-claude", "model": "test"})
            prompt = value["message"]["content"]
            if Path("empty").exists() and "Implementa y ejecuta pruebas pertinentes." in prompt and "Indicaciones de la persona" not in prompt:
                print("aviso del proveedor por stderr", file=sys.stderr, flush=True)
                emit({"type": "result", "subtype": "success", "is_error": False, "stop_reason": "end_turn"})
                continue
            if Path("require-permission").exists() and "Implementa y ejecuta pruebas pertinentes." in prompt:
                pending = prompt
                emit({"type": "control_request", "request_id": "permission-test", "request": {"subtype": "can_use_tool", "tool_name": "Edit", "input": {"file_path": "result.txt"}}})
                continue
            emit({"type": "assistant", "message": {"content": [{"type": "text", "text": text(prompt)}]}})
            emit({"type": "result", "subtype": "success", "is_error": False, "usage": {"input_tokens": 10, "output_tokens": 20}})
        elif value.get("type") == "control_response" and pending:
            allowed = value["response"]["response"]["behavior"] == "allow"
            output = text(pending) if allowed else json.dumps({"complete": False, "summary": "permiso denegado"})
            emit({"type": "assistant", "message": {"content": [{"type": "text", "text": output}]}})
            emit({"type": "result", "subtype": "success", "is_error": False})
            pending = None
else:
    prompt = sys.stdin.read()
    emit({"type": "system", "subtype": "init", "session_id": "test-cursor", "model": "test"})
    if Path("require-question").exists() and "Implementa y ejecuta pruebas pertinentes." in prompt and "respuesta-e2e" not in prompt:
        emit({"type": "tool_call", "subtype": "started", "call_id": "question-test", "tool_call": {"askQuestionToolCall": {"args": {"questions": [{"id": "choice", "question": "¿Cómo continuar?", "options": [{"label": "respuesta-e2e"}]}]}}}})
        emit({"type": "result", "subtype": "success", "is_error": False})
        sys.exit(0)
    emit({"type": "assistant", "message": {"role": "assistant", "content": [{"type": "text", "text": text(prompt)}]}})
    emit({"type": "result", "subtype": "success", "is_error": False, "usage": {"inputTokens": 10, "outputTokens": 20}})
