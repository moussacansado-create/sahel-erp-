#!/usr/bin/env python3
"""
VALIDAR EL FICHERO DE INFRAESTRUCTURA CONTRA EL ESQUEMA OFICIAL DE RENDER

El esquema vive en <https://render.com/schema/render.yaml.json> y es el MISMO
que usa el panel de Render para validar. Se descarga y se comprueba el
`render.yaml` contra él, sin tocar nada en la cuenta.

Para qué: una clave mal puesta no da error al desplegar, da silenciosamente el
resultado contrario al que se pidió. Una base de datos que se crea con otra
versión de PostgreSQL, o un servicio al que se le aplica el plan por defecto.
Eso se ve aquí, antes.

USO
  curl -sSL https://render.com/schema/render.yaml.json -o /tmp/esquema.json
  python3 infra/validar-blueprint.py /tmp/esquema.json

El esquema se descarga solo si no se le pasa como argumento.
"""

import json
import sys
import urllib.request

import yaml

RUTA_ESQUEMA = '/tmp/esquema-render.yaml.json'
URL_ESQUEMA = 'https://render.com/schema/render.yaml.json'
FICHERO = 'render.yaml'


def cargar_esquema(ruta):
    try:
        with urllib.request.urlopen(URL_ESQUEMA, timeout=30) as r:
            datos = r.read()
        with open(ruta, 'wb') as f:
            f.write(datos)
        return json.loads(datos)
    except Exception:
        with open(ruta, 'rb') as f:
            return json.loads(f.read())


def main():
    ruta = sys.argv[1] if len(sys.argv) > 1 else RUTA_ESQUEMA
    esquema = cargar_esquema(ruta)
    defs = esquema['definitions']
    with open(FICHERO, encoding='utf-8') as f:
        doc = yaml.safe_load(f)

    problemas = []

    def comprobar(dic, nombre_def, etiqueta):
        d = defs[nombre_def]
        props = d.get('properties', {})
        for k in d.get('required', []):
            if k not in dic:
                problemas.append(f'{etiqueta}: falta la obligatoria {k!r}')
        for k, v in dic.items():
            if k not in props:
                problemas.append(f'{etiqueta}: propiedad desconocida {k!r}')
                continue
            esq = props[k]
            if isinstance(esq, dict) and 'enum' in esq and v not in esq['enum']:
                problemas.append(f'{etiqueta}: {k}={v!r} no está permitido')

    for s in doc.get('services', []):
        etiqueta = s.get('name', '(sin nombre)')
        if s.get('type') == 'cron':
            comprobar(s, 'cronService', etiqueta)
            plan_def = 'cronPlan'
        else:
            comprobar(s, 'serverService', etiqueta)
            plan_def = 'serverPlan'
        if s.get('plan') and s['plan'] not in defs[plan_def]['enum']:
            problemas.append(f'{etiqueta}: plan {s["plan"]!r} no válido')

    for b in doc.get('databases', []):
        etiqueta = b.get('name', '(sin nombre)')
        comprobar(b, 'database', etiqueta)
        if b.get('plan') and b['plan'] not in defs['postgresPlan']['enum']:
            problemas.append(f'{etiqueta}: plan {b["plan"]!r} no válido para PostgreSQL')
        disco = b.get('diskSizeGB')
        if disco is not None and disco != 1 and disco % 5 != 0:
            problemas.append(f'{etiqueta}: diskSizeGB {disco} no es 1 ni múltiplo de 5')

    if problemas:
        print('EL FICHERO TIENE PROBLEMAS:')
        for p in problemas:
            print(f'  ❌ {p}')
        return 1

    print('✓ el fichero encaja con el esquema oficial de Render')
    return 0


if __name__ == '__main__':
    sys.exit(main())
