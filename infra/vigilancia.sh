#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
# VIGILANCIA DE SAHEL ERP
# ═══════════════════════════════════════════════════════════════════════════
#
# Comprueba que la aplicación responde Y que la base de datos contesta, y avisa
# si algo de eso falla.
#
# ───────────────────────────────────────────────────────────────────────────
#
# POR QUÉ ESTO Y POR QUÉ NO BASTA CON EL REINICIO DE RENDER
#
# Render reinicia el servicio cuando la salud falla. Eso recupera la aplicación:
# bien. Pero nadie se entera. Un reinicio que funciona a las cuatro de la
# mañana y que nadie ve es un incidente que se repite a la semana siguiente.
#
# Esto es el otro mitad: AVISAR. Si el ERP no está, hay que saberlo en el
# momento, no al día siguiente cuando alguien pregunta por qué no le funciona.
#
# ───────────────────────────────────────────────────────────────────────────
#
# CÓMO SE USA
#
#   · Como tarea programada de Render (cada 5 minutos).
#   · Como acción de GitHub Actions (cada 10 minutos), sin coste.
#   · A mano, para comprobar ahora mismo.
#
# ───────────────────────────────────────────────────────────────────────────

set -uo pipefail

URL="${HEALTH_URL:-https://sahel-erp.onrender.com/api/health}"
ESPERA="${HEALTH_TIMEOUT:-20}"
CLAVE="${HEALTH_CLAVE:-}"

avisar() {
  local mensaje="$1"
  echo "  ! ${mensaje}"
  if [ -n "${ALERTA_WEBHOOK:-}" ]; then
    curl -sS -m 20 -X POST -H 'Content-Type: application/json' \
      --data "$(python3 -c 'import json,sys; print(json.dumps({"text": sys.argv[1]}))' "${mensaje}")" \
      "${ALERTA_WEBHOOK}" >/dev/null 2>&1 || echo "  ! (y el aviso tampoco se pudo mandar)"
  fi
}

echo "▸ vigilando ${URL}"

# El código de salida de curl no es el código HTTP: si la conexión falla,
# curl no imprime nada y sale con error. Con un `|| echo 000` al final se
# juntaban las dos cosas y salía «000000», que no es un código que se pueda
# enseñar a nadie. Ahora se pide el código HTTP y, si no hay, se pone 000.
CODIGO="$(curl -sS -m "${ESPERA}" -o /tmp/sahel-salud.json -w '%{http_code}' \
  ${CLAVE:+-H "Authorization: Bearer ${CLAVE}"} "${URL}" 2>/dev/null || echo 000)"

CUERPO="$(cat /tmp/sahel-salud.json 2>/dev/null | head -c 300)"

if [ "${CODIGO}" = "200" ]; then
  echo "  ✓ responde bien (${CUERPO})"
  exit 0
fi

echo "  ✗ la salud devolvió ${CODIGO}: ${CUERPO}"
avisar "Sahel ERP · NO RESPONDE (HTTP ${CODIGO}). La URL es ${URL}."
exit 1