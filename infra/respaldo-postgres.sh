#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
# RESPALDO DIARIO DE LA BASE DE DATOS DE SAHEL ERP
# ═══════════════════════════════════════════════════════════════════════════
#
# Lo ejecuta la tarea programada de Render una vez al día.
#
# ───────────────────────────────────────────────────────────────────────────
#
# EL ORDEN DE LAS COSAS, Y POR QUÉ ES ESTE
#
#   1. VOLCAR      pg_dump. La base entera, en formato propio.
#   2. COMPROBAR   pg_restore --list. Un volcado que no se puede leer no es
#                  una copia: es un fichero que ocupa sitio.
#   3. SUMAR      sha256. Para saber después si lo que se descargó es lo
#                  mismo que se mandó.
#   4. COMPRIMIR  gzip. Una base de fábrica son unos pocos megas; el ancho
#                  de banda es lo que cuesta, no el disco.
#   5. MANDAR     al almacén de fuera de Render.
#   6. PODAR      borrar las copias más viejas que la retención.
#
# El paso 2 es el que separa una copia de un archivo. Sin él, un volcado a
# medio escribir se mandaría al almacén con toda la autoridad del mundo y
# no se sabría hasta el día queRestore hace falta.
#
# ───────────────────────────────────────────────────────────────────────────
#
# POR QUÉ FALLA RUIDOSO
#
# Si la copia no se puede hacer, esto tiene que verse HOY. Un respaldo que
# falla en silencio durante tres semanas es peor que no tener respaldo: da
# una tranquilidad que no es verdad.

set -euo pipefail

: "${DATABASE_URL:?hace falta DATABASE_URL}"

RETENCION="${RETENCION_DIAS:-30}"
PREFIJO="${COPIA_PREFIJO:-sahel-erp/}"
MARCA="$(date -u +%Y%m%d-%H%M%S)"
CLAVE="${PREFIJO}${MARCA}-sahel-erp.dump.gz"
TRABAJO="$(mktemp -d)"
VOLCADO="${TRABAJO}/sahel-erp-${MARCA}.dump"

avisar() {
  local mensaje="$1"
  echo "  ! ${mensaje}"
  if [ -n "${ALERTA_WEBHOOK:-}" ]; then
    curl -sS -m 20 -X POST -H 'Content-Type: application/json' \
      --data "$(python3 -c 'import json,sys; print(json.dumps({"text": sys.argv[1]}))' "${mensaje}")" \
      "${ALERTA_WEBHOOK}" >/dev/null 2>&1 || echo "  ! (y el aviso tampoco se pudo mandar)"
  fi
}

fallar() {
  local codigo=$?
  echo "  ✗ el respaldo ha fallado (código ${codigo})"
  avisar "Sahel ERP · el respaldo diario de la base ha FALLADO. Hay que mirarlo hoy."
  rm -rf "${TRABAJO}"
  exit "${codigo}"
}
trap fallar ERR

echo "▸ respaldo del $(date -u +%FT%TZ)"

# ── 1 · EL VOLCADO ──────────────────────────────────────────────────────────
pg_dump \
  --dbname="${DATABASE_URL}" \
  --format=custom \
  --no-owner \
  --no-acl \
  --compress=6 \
  --file="${VOLCADO}"

# ── 2 · QUE SE PUEDA LEER ──────────────────────────────────────────────────
pg_restore --list "${VOLCADO}" > /dev/null

TAMANO="$(du -h "${VOLCADO}" | cut -f1)"
SUMA="$(sha256sum "${VOLCADO}" | cut -d' ' -f1)"
echo "  ✓ volcado correcto: ${TAMANO}, sha256 ${SUMA:0:16}…"

# ── 3 · COMPRIMIR ──────────────────────────────────────────────────────────
gzip -9 -c "${VOLCADO}" > "${VOLCADO}.gz"
COMPRIMIDO="$(du -h "${VOLCADO}.gz" | cut -f1)"
echo "  ✓ comprimido: ${COMPRIMIDO}"

# ── 4 · MANDAR FUERA DE RENDER ─────────────────────────────────────────────
if [ -n "${COPIA_S3_BUCKET:-}" ]; then
  python3 /usr/local/bin/almacen.py subir "${VOLCADO}.gz" "${CLAVE}"
  echo "  ✓ mandada al almacén: ${CLAVE}"

  # ── 5 · PODAR ─────────────────────────────────────────────────────────────
  python3 /usr/local/bin/almacen.py borrar-antiguos "${RETENCION}" --prefijo "${PREFIJO}"
else
  echo "  ⚠ NO HAY ALMACÉN EXTERNO CONFIGURADO (COPIA_S3_BUCKET vacío)."
  echo "    La copia NO sale de Render. Las copias de dentro las hace Render"
  echo "    (exportación lógica diaria y recuperación a un punto en el tiempo),"
  echo "    pero si el proyecto se cierra, esa copia se va con él."
  avisar "Sahel ERP · el respaldo se hizo pero NO se mandó a ningún sitio externo."
fi

# ── 6 · SIMULACRO DE RESTAURACIÓN (una vez a la semana) ───────────────────
#
# Un respaldo que nunca se ha restaurado no es un respaldo: es una carpeta con
# confianza. Una vez a la semana, la copia se restaura en una base temporal de
# la MISMA instancia y se comparan los números de filas. No cuesta nada (una
# base más dentro del mismo PostgreSQL no se paga aparte) y es lo único que
# convierte «hemos hecho una copia» en «sabemos que se puede volver».
#
# Se hace el DOMINGO: entre semana es ruido, y una vez a la semana es
# suficiente para que un problema aparezca a tiempo.
DIA_SEMANA="$(date -u +%u)"   # 1 = lunes … 7 = domingo
if [ "${DIA_SEMANA}" = "7" ] || [ "${SIMULAR_RESTAURACION:-0}" = "1" ]; then
  echo "▸ simulacro de restauración (la copia se levanta en una base temporal)"
  if bash /usr/local/bin/drill-restauracion.sh; then
    echo "  ✓ la copia se puede restaurar de verdad"
  else
    echo "  ✗ la copia NO se puede restaurar"
    avisar "Sahel ERP · la copia de seguridad NO se puede restaurar. Hay que mirarlo hoy."
    exit 1
  fi
fi

rm -rf "${TRABAJO}"
echo "▸ respaldo terminado"
exit 0