#!/bin/bash
#
# ─────────────────────────────────────────────────────────────────────────────
#
# LA SUITE ENTERA, EN ORDEN
#
# Por que un guion y no el "npm test": el programa tiene treinta y tantos
# ficheros de prueba y cada uno levanta su base y su servidor. En un solo
# comando se ejecutan todos, uno detras de otro, y se dice al final cuantos
# han pasado y cuantos han fallado.
#
# EN ORDEN, Y NO EN PARALELO. Dos pruebas a la vez se pisan: cada una levanta su
# base, pero la CPU y la memoria son las mismas, y una prueba que se queda
# sin aire falla por motivos que no tienen nada que ver con lo que comprueba.
# La verdad de un ERP se cuenta mal si las pruebas se tiran unas a otras.
#
# ─────────────────────────────────────────────────────────────────────────────
#
# QUE PRUEBAS SE QUEDAN FUERA, Y POR QUE
#
#   · comisiones.test.mjs y comisiones-ui.test.mjs — pruebas de extremo a
#     extremo contra el SERVICIO PUBLICO, con un usuario y una clave de verdad
#     (TEST_PASS). No se pueden ejecutar en la integracion continua: no hay ni
#     servicio ni credenciales. Se ejecutan a mano, cuando el ERP esta en
#     marcha.
#
# Las de navegador se saltan solas si no esta puppeteer instalado, y lo dicen.
#
# ─────────────────────────────────────────────────────────────────────────────
#
set -u
cd "$(dirname "$0")/.."

CARPETA="${SUITE_CARPETA:-/tmp/sahel-suite-$(date +%s)}"
mkdir -p "$CARPETA"

CORRECTAS=0
FALLIDAS=0
FALLOS=""

for f in server/tests/*.test.js server/tests/*.test.mjs; do
  [ -e "$f" ] || continue
  nombre=$(basename "$f")
  case "$nombre" in
    comisiones.test.mjs|comisiones-ui.test.mjs) continue ;;
  esac

  log="$CARPETA/$nombre.log"
  timeout -k 10 "${SUITE_TIMEOUT:-300}" node "$f" > "$log" 2>&1
  codigo=$?

  if [ $codigo -eq 0 ]; then
    CORRECTAS=$((CORRECTAS + 1))
    echo "  OK    $nombre"
  elif [ $codigo -eq 124 ] || [ $codigo -eq 137 ]; then
    FALLIDAS=$((FALLIDAS + 1))
    FALLOS="$FALLOS $nombre(colgado)"
    echo "  COLGA $nombre"
  else
    FALLIDAS=$((FALLIDAS + 1))
    FALLOS="$FALLOS $nombre"
    echo "  FALLA $nombre (codigo $codigo)"
  fi
done

echo ""
echo "============================================================"
echo "  $CORRECTAS correctas, $FALLIDAS fallidas"
echo "============================================================"
[ -n "$FALLOS" ] && echo "  Fallidas:$FALLOS"
echo "  Los logs estan en $CARPETA"

[ $FALLIDAS -eq 0 ] || exit 1
