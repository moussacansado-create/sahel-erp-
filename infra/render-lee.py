#!/usr/bin/env python3
"""
LEER LOS RECURSOS DE RENDER SIN ENSUCIAR LOS GUIONES

POR QUÉ ESTE FICHERO EXISTE

La API de Render devuelve cada servicio envuelto en {"service": {...}} y cada
base en {"postgres": {...}}. Meter ese JSON en una línea de shell es un
invierno de comillas: cada comilla que se equivoca rompe el guion entero.
Por eso el trabajo se hace aquí, en un fichero, y el shell solo pide una
línea por recurso.

USO
   ... | python3 infra/render-lee.py servicios     -> id nombre slug suspendido motivo
   ... | python3 infra/render-lee.py bases         -> id nombre plan disco
   ... | python3 infra/render-lee.py env-vars      -> solo las CLAVES (nunca los valores)
"""

import json, sys

def items(d):
    if isinstance(d, list):
        return d
    if isinstance(d, dict):
        return d.get("data", []) or []
    return []

def main():
    modo = sys.argv[1] if len(sys.argv) > 1 else "servicios"
    crudo = sys.stdin.read().strip()
    if not crudo:
        return
    try:
        d = json.loads(crudo)
    except Exception:
        return
    for it in items(d):
        if modo == "servicios":
            s = it.get("service", it)
            print(" ".join([
                str(s.get("id", "")),
                str(s.get("name", "")),
                str(s.get("slug", "")),
                str(s.get("suspended", "")),
                ",".join(s.get("suspenders", []) or []),
            ]))
        elif modo == "bases":
            p = it.get("postgres", it)
            print(" ".join([
                str(p.get("id", "")),
                str(p.get("name", "")),
                str(p.get("plan", "")),
                str((p.get("disk") or {}).get("sizeGB", "")),
            ]))
        elif modo == "env-vars":
            v = it.get("envVar", it)
            # SOLO la clave: un valor de variable es un secreto.
            print(v.get("key", ""))


if __name__ == "__main__":
    main()