#!/usr/bin/env python3
"""Simulador de la API de Render, SOLO para probar infra/publicar.sh."""
import json, os
from http.server import BaseHTTPRequestHandler, HTTPServer

HAY_BLUEPRINT = os.environ.get("MOCK_BLUEPRINT", "1") == "1"
REGISTRO = os.environ.get("MOCK_REGISTRO", "/tmp/mock-llamadas.log")

SERVICIO = {
    "id": "srv-abc123", "name": "sahel-erp", "type": "web",
    "ownerId": "own-mali", "suspended": "suspended",
    "suspenders": ["payment_required"], "plan": "free",
    "repo": "https://github.com/moussacansado-create/sahel-erp-",
    "branch": "main", "serviceDetails": {"plan": "free"},
}
POSTGRES = {
    "id": "dpg-nuevo123", "name": "sahel-db", "plan": "0.1c-256mb",
    "ownerId": "own-mali", "diskSizeGB": 5, "version": "16",
}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _cuerpo(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n).decode() if n else ""

    def _registro(self, metodo, ruta, cuerpo=""):
        # Solo la ruta y, en las variables, las CLAVES: los valores son
        # secretos y no se escriben en ningun fichero.
        extra = ""
        if "env-vars" in ruta and cuerpo:
            try:
                extra = " claves=" + ",".join(sorted(k["key"] for k in json.loads(cuerpo)))
            except Exception:
                pass
        elif cuerpo and "postgres" in ruta:
            try:
                d = json.loads(cuerpo)
                extra = " name=" + str(d.get("name")) + " plan=" + str(d.get("plan")) \
                    + " disco=" + str(d.get("diskSizeGB")) + " pg=" + str(d.get("version"))
            except Exception:
                pass
        with open(REGISTRO, "a", encoding="utf-8") as f:
            f.write(metodo.ljust(6) + " " + ruta + extra + "\n")

    def do_GET(self):
        self._registro("GET", self.path)
        if self.path == "/v1/services":
            return self._json([SERVICIO])
        if self.path == "/v1/blueprints":
            bp = [{"id": "bp-1", "repo": SERVICIO["repo"]}] if HAY_BLUEPRINT else []
            return self._json(bp)
        if self.path == "/v1/postgres":
            return self._json([POSTGRES] if HAY_BLUEPRINT else [])
        if self.path == "/v1/postgres/" + POSTGRES["id"] + "/connection-info":
            return self._json({"connectionString": "postgresql://u:p@host:5432/sahel"})
        if self.path.startswith("/v1/services/") and self.path.endswith("/env-vars"):
            return self._json([{"key": "NODE_ENV", "value": "production"}])
        if self.path in ("/health", "/api/health"):
            return self._json({"ok": True})
        return self._json({"message": "ruta no simulada: " + self.path}, 404)

    def do_POST(self):
        cuerpo = self._cuerpo()
        self._registro("POST", self.path, cuerpo)
        if self.path == "/v1/postgres":
            return self._json(POSTGRES, 201)
        return self._json({"ok": True})

    def do_PUT(self):
        cuerpo = self._cuerpo()
        self._registro("PUT", self.path, cuerpo)
        return self._json({"ok": True})

    def do_PATCH(self):
        cuerpo = self._cuerpo()
        self._registro("PATCH", self.path, cuerpo)
        return self._json({"ok": True})


if __name__ == "__main__":
    port = int(os.environ.get("MOCK_PORT", "8099"))
    HTTPServer(("127.0.0.1", port), H).serve_forever()
