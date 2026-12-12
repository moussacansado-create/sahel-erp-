#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
# SIMULACRO DE RESTAURACIÓN DE SAHEL ERP
# ═══════════════════════════════════════════════════════════════════════════
#
# ───────────────────────────────────────────────────────────────────────────
#
# QUÉ ES ESTO
#
# Un backup que nunca se ha restaurado no es un backup: es una carpeta con
# confianza. Este script baja la última copia, la restaura ENTERA en una base
# de datos temporal de la MISMA instancia y compara el número de filas de cada
# tabla. Si las cuentas cuadran, la copia sirve. Si no, hay que enterarse hoy.
#
# ───────────────────────────────────────────────────────────────────────────
#
# POR QUÉ UNA BASE TEMPORAL Y NO OTRA INSTANCIA
#
# Porque una base de datos normal dentro de la misma instancia de Render no
# se paga aparte: es una base más, en el mismo PostgreSQL. Una instancia
# nueva sí costaría 6 dólares al mes, para usarla un rato al mes. Esto no
# cuesta nada y hace exactamente lo mismo.
#
# Y la base temporal se BORRA al terminar, siempre. La de producción no se
# toca en ningún momento: solo se lee.
#
# ───────────────────────────────────────────────────────────────────────────
#
# EL ORDEN
#
#   1. BAJAR la última copia del almacén (o usar una local).
#   2. CREAR una base temporal.
#   3. RESTAURAR dentro.
#   4. COMPARAR tabla por tabla.
#   5. BORRAR la base temporal. Siempre.
#
# ───────────────────────────────────────────────────────────────────────────

set -euo pipefail

: "${DATABASE_URL:?hace falta DATABASE_URL}"

TRABAJO="$(mktemp -d)"
BASE="sahel_drill_$(date -u +%Y%m%d%H%M%S)"

limpiar() {
  local codigo=$?
  # La base temporal se borra SIEMPRE, aunque algo falle. Dejarla puesta
  # ocupa sitio y confunde a quien mire la base después.
  if [ -n "${BASE:-}" ]; then
    psql "${DATABASE_URL}" -q -c "DROP DATABASE IF EXISTS \"${BASE}\"" >/dev/null 2>&1 || true
  fi
  rm -rf "${TRABAJO}"
  exit "${codigo}"
}
trap limpiar EXIT

echo "▸ simulacro de restauración del $(date -u +%FT%TZ)"

# ── 1 · LA COPIA ───────────────────────────────────────────────────────────
VOLCADO="${TRABAJO}/copia.dump"
if [ -n "${COPIA_LOCAL:-}" ]; then
  echo "  · usando la copia local ${COPIA_LOCAL}"
  cp "${COPIA_LOCAL}" "${VOLCADO}"
else
  if [ -z "${COPIA_S3_BUCKET:-}" ]; then
    echo "  ✗ no hay copia local (COPIA_LOCAL) ni almacén externo configurado"
    exit 1
  fi
  CLAVE="$(python3 /usr/local/bin/almacen.py listar --prefijo "${COPIA_PREFIJO:-sahel-erp/}" | tail -1 | cut -f1)"
  if [ -z "${CLAVE}" ]; then
    echo "  ✗ no hay ninguna copia en el almacén"
    exit 1
  fi
  echo "  · bajando ${CLAVE}"
  python3 /usr/local/bin/almacen.py descargar "${CLAVE}" "${VOLCADO}.gz"
  gunzip -f "${VOLCADO}.gz"
fi

pg_restore --list "${VOLCADO}" > /dev/null
echo "  ✓ la copia se lee bien"

# ── 2 · LA BASE TEMPORAL ───────────────────────────────────────────────────
psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -q \
  -c "CREATE DATABASE \"${BASE}\""
echo "  ✓ base temporal creada: ${BASE}"

# La URL de la base temporal: la misma conexión, otro nombre de base.
URL_RESTAURAR="$(python3 - "${DATABASE_URL}" "${BASE}" <<'PY'
import sys, urllib.parse
u = urllib.parse.urlsplit(sys.argv[1])
ruta = '/' + urllib.parse.quote(sys.argv[2])
print(urllib.parse.urlunsplit((u.scheme, u.netloc, ruta, u.query, '')))
PY
)"

# ── 3 · RESTAURAR ──────────────────────────────────────────────────────────
pg_restore --dbname="${URL_RESTAURAR}" --no-owner --no-acl --exit-on-error "${VOLCADO}"
echo "  ✓ restaurada"

# ── 4 · COMPARAR ───────────────────────────────────────────────────────────
#
# Una consulta por tabla, con el nombre de la tabla delante. \gexec ejecuta
# cada línea que devuelve la consulta, así que el resultado es una tabla con
# una fila por cada tabla de la base.
cat > "${TRABAJO}/contar.sql" <<'SQL'
SELECT format('SELECT %L AS tabla, count(*)::bigint AS filas FROM %I.%I',
                table_name, table_schema, table_name)
  FROM information_schema.tables
 WHERE table_schema = 'public'
   AND table_type = 'BASE TABLE'
   AND table_name <> 'schema_migrations'
\gexec
SQL

ORIGEN="${TRABAJO}/origen.txt"
DESTINO="${TRABAJO}/destino.txt"
psql "${DATABASE_URL}" -At -v ON_ERROR_STOP=1 -f "${TRABAJO}/contar.sql" | sort > "${ORIGEN}"
psql "${URL_RESTAURAR}" -At -v ON_ERROR_STOP=1 -f "${TRABAJO}/contar.sql" | sort > "${DESTINO}"

if diff -q "${ORIGEN}" "${DESTINO}" > /dev/null; then
  TOTAL="$(wc -l < "${ORIGEN}")"
  FILAS="$(awk -F'|' '{s+=$2} END {print s+0}' "${ORIGEN}")"
  echo "  ✓ las ${TOTAL} tablas tienen EXACTAMENTE las mismas filas (${FILAS} en total)"
  echo "  ✓ LA COPIA SIRVE: se puede restaurar"
else
  echo "  ✗ LAS TABLAS NO CUADRAN:"
  diff "${ORIGEN}" "${DESTINO}" | head -30 || true
  exit 1
fi