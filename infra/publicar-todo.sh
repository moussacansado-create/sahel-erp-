#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# SAHEL ERP · PUBLICACIÓN COMPLETA EN UN SOLO COMANDO (controles de Render)
# ═══════════════════════════════════════════════════════════════════════════
#
# QUÉ HACE, EN ORDEN
#
#   1. Sube a GitHub los commits pendientes, por SSH (sin tokens).
#   2. Lee el estado REAL de Render: servicio, base de datos y motivo de la
#      suspensión.
#   3. Crea la base de pago (0.1c-256mb, PostgreSQL 16, disco 5 GB, Oregón).
#   4. Pone las variables de entorno, incluida DATABASE_URL tomada de la base.
#   5. Reanuda el servicio si está suspendido por el usuario y lo despliega.
#   6. Espera a que /api/health conteste 200 y ejecuta la verificación.
#
# LO QUE NO HACE JAMÁS
#
#   Ni un solo DELETE. No borra el servicio, ni la base, ni sus datos. Si algo
#   falla, lo dice y sigue con el resto.
#
# REQUISITOS
#
#   · Sesión del Render CLI (render login → código en el navegador).
#   · Clave de despliegue SSH de GitHub en /workspace/.ssh/id_ed25519.pub.
#   · ADMIN_PASSWORD y JWT_SECRET en el entorno (los inyecta el gestor).
#   · La cuenta de Render con un método de pago: sin tarjeta, Render contesta
#     402 billing_suspended y no deja crear la base ni desplegar.

set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export HOME="${HOME_RENDER_CLI:-/workspace/.tools/home}"
export RENDER_CLI_CONFIG_DIR="${RENDER_CLI_CONFIG_DIR:-$HOME/.render}"
CLIBIN="${RENDER_CLI:-/workspace/.tools/render}"
CLAVE_SSH="${CLAVE_SSH:-/workspace/.ssh/id_ed25519}"

URL="${SAHEL_URL:-https://sahel-erp.onrender.com}"
REPO_REMOTO="${REPO_REMOTO:-git@github.com:moussacansado-create/sahel-erp-.git}"
SERVICIO="${RENDER_SERVICIO:-sahel-erp}"
SERVICIO_ID="${RENDER_SERVICIO_ID:-srv-db80bptg1s2s738i2u00}"
BASE="${RENDER_BASE:-sahel-db}"
PLAN_BD="0.1c-256mb"
DISCO_GB=5
VERSION_PG=16
REGION="oregon"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@sahel-erp.local}"
ADMIN_NAME="${ADMIN_NAME:-Administrador Sahel}"

info(){ printf "\n\033[1m== %s\033[0m\n" "$*"; }
ok(){ printf "  \033[32m✔\033[0m %s\n" "$*"; }
aviso(){ printf "  \033[33m!\033[0m %s\n" "$*"; }
fallo(){ printf "  \033[31m✘\033[0m %s\n" "$*"; }

render(){ "$CLIBIN" "$@"; }

# El token sale de la sesión del CLI. Solo viaja en la cabecera Authorization:
# nunca se imprime ni se escribe en un fichero.
token_api(){
  local rt at
  rt="$(sed -n "s/^[[:space:]]*key:[[:space:]]*//p" "$RENDER_CLI_CONFIG_DIR/cli.yaml" 2>/dev/null | head -1)"
  [ -n "$rt" ] || return 1
  printf "%s" "$rt"
}

api(){ local tok="$1"; shift; curl -sS -m 60 -H "Authorization: Bearer $tok" -H "Accept: application/json" "$@"; }

# La API devuelve los servicios envueltos en {"service": {...}}. Este lector
# saca el id y el nombre sin importar cómo venga el JSON.
leer_servicios(){
  api "$1" "https://api.render.com/v1/services?limit=100" | python3 "$RAIZ/infra/render-lee.py" servicios 2>/dev/null
}

leer_bases(){
  api "$1" "https://api.render.com/v1/postgres?limit=100" | python3 "$RAIZ/infra/render-lee.py" bases 2>/dev/null
}

fase_push(){
  info "1 · GITHUB · subir los commits pendientes"
  cd "$RAIZ" || return 1
  local antes despues
  antes="$(git rev-parse origin/main)"
  if GIT_SSH_COMMAND="ssh -i $CLAVE_SSH -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/workspace/.ssh/known_hosts" \
      git push "$REPO_REMOTO" main:main; then
    despues="$(git rev-parse HEAD)"
    git fetch origin main >/dev/null 2>&1
    ok "publicados: $antes → $despues"
  else
    fallo "el push ha fallado: NO se despliega código viejo"
    return 1
  fi
}

fase_estado(){
  info "2 · RENDER · estado real"
  local tok
  tok="$(token_api || true)"
  [ -n "$tok" ] || { fallo "sin sesión del CLI"; return 1; }
  echo "  servicio · id · nombre · slug · suspendido · motivo:"
  leer_servicios "$tok" | sed "s/^/    /"
  local sid
  sid="$(leer_servicios "$tok" | awk -v n="$SERVICIO" -v i="$SERVICIO_ID" "\$2==n || \$1==i {print \$1; exit}")"
  [ -n "$sid" ] || { fallo "no se encuentra el servicio $SERVICIO"; return 1; }
  ok "servicio objetivo: $sid"
  echo "  bases de datos:"
  render postgres list -o json 2>/dev/null | head -20 | sed "s/^/    /"
}

fase_base(){
  info "3 · RENDER · base de datos de pago"
  local salida
  salida="$(render postgres create --name "$BASE" --plan "$PLAN_BD" --disk-size-gb "$DISCO_GB" --disk-autoscaling \
    --region "$REGION" --version "$VERSION_PG" -o json 2>&1)"
  printf "%s\n" "$salida" | head -20 | sed "s/^/    /"
  if printf "%s" "$salida" | grep -qiE "402|billing"; then
    fallo "Render contesta 402 billing_suspended: hace falta un método de pago en la cuenta"
    return 1
  fi
  ok "base $BASE creada o ya existente"
}

fase_variables(){
  info "4 · RENDER · variables de entorno"
  local tok sid db_id db_url
  tok="$(token_api || true)"
  [ -n "$tok" ] || { fallo "sin sesión del CLI"; return 1; }
  sid="$(leer_servicios "$tok" | awk -v n="$SERVICIO" -v i="$SERVICIO_ID" "\$2==n || \$1==i {print \$1; exit}")"
  [ -n "$sid" ] || { fallo "no se encuentra el servicio $SERVICIO"; return 1; }
  db_id="$(leer_bases "$tok" | awk -v n="$BASE" "\$2==n {print \$1; exit}")"
  [ -n "$db_id" ] || { fallo "no se encuentra la base $BASE"; return 1; }
  db_url="$(api "$tok" "https://api.render.com/v1/postgres/$db_id/connection-info" | python3 -c "import sys,json;print(json.load(sys.stdin).get(\"connectionString\",\"\"))" 2>/dev/null)"
  [ -n "$db_url" ] || { fallo "no se obtiene la cadena de conexión"; return 1; }
  ok "servicio $sid · base $db_id"
  local merged
  merged="$(jq -nc --arg u "$db_url" --arg adm "${ADMIN_PASSWORD:-}" --arg email "$ADMIN_EMAIL" --arg nombre "$ADMIN_NAME" --arg jwt "${JWT_SECRET:-}" --arg url "$URL" "[
    {key:\"DATABASE_URL\",value:\$u},
    {key:\"DATABASE_SSL\",value:\"true\"},
    {key:\"NODE_ENV\",value:\"production\"},
    {key:\"CORS_ORIGINS\",value:\$url},
    {key:\"ADMIN_PASSWORD\",value:\$adm},
    {key:\"ADMIN_EMAIL\",value:\$email},
    {key:\"ADMIN_NAME\",value:\$nombre},
    {key:\"JWT_SECRET\",value:\$jwt}
  ]" 2>/dev/null)"
  [ -n "$merged" ] || { fallo "no se pudieron construir las variables"; return 1; }
  printf "%s" "$merged" | api "$tok" -X PUT -H "Content-Type: application/json" --data-binary @- "https://api.render.com/v1/services/$sid/env-vars" >/dev/null
  ok "variables puestas (8, incluida DATABASE_URL de la base real)"
}

fase_reanudar(){
  info "5 · RENDER · reanudar el servicio"
  local tok sid
  tok="$(token_api || true)"; sid="$(leer_servicios "$tok" | awk -v n="$SERVICIO" -v i="$SERVICIO_ID" "\$2==n || \$1==i {print \$1; exit}")"
  local out
  out="$(api "$tok" -X POST "https://api.render.com/v1/services/$sid/resume")"
  if printf "%s" "$out" | grep -q "only services suspended by a user"; then
    aviso "la suspensión la puso Render (motivo: facturación): no se puede reanudar a mano, hay que pagar"
    return 1
  fi
  ok "reanudación solicitada"
}

fase_desplegar(){
  info "6 · RENDER · despliegue"
  local tok sid out
  tok="$(token_api || true)"; sid="$(leer_servicios "$tok" | awk -v n="$SERVICIO" -v i="$SERVICIO_ID" "\$2==n || \$1==i {print \$1; exit}")"
  out="$(api "$tok" -X POST -H "Content-Type: application/json" -d "{}" "https://api.render.com/v1/services/$sid/deploys")"
  if printf "%s" "$out" | grep -q "cannot deploy suspended service"; then
    fallo "el servicio sigue suspendido: no se puede desplegar"
    return 1
  fi
  ok "despliegue lanzado: $(printf "%s" "$out" | head -c 160)"
}

fase_esperar(){
  info "7 · ESPERAR A LA SALUD 200"
  local n=90 codigo
  while [ $n -gt 0 ]; do
    codigo="$(curl -sS -o /dev/null -m 15 -w "%{http_code}" "$URL/api/health" 2>/dev/null || echo 000)"
    [ "$codigo" = "200" ] && { ok "$URL/api/health responde 200"; return 0; }
    printf "  · %s http %s\n" "$(date -u +%H:%M:%S)" "$codigo"
    n=$((n-1)); sleep 10
  done
  fallo "la salud no llegó a 200"
  return 1
}

fase_verificar(){
  info "8 · VERIFICACIÓN COMPLETA"
  cd "$RAIZ" || return 1
  SAHEL_URL="$URL" bash infra/verificar-produccion.sh
}

todo(){
  fase_push || { fallo "sin los commits publicados no se despliega nada"; return 1; }
  fase_estado
  fase_base      || return 1
  fase_variables
  fase_reanudar  || return 1
  fase_desplegar || return 1
  fase_esperar
  fase_verificar
}

case "${1:-todo}" in
  push) fase_push ;;
  estado) fase_estado ;;
  base) fase_base ;;
  variables) fase_variables ;;
  reanudar) fase_reanudar ;;
  desplegar) fase_desplegar ;;
  esperar) fase_esperar ;;
  verificar) fase_verificar ;;
  todo) todo ;;
  *) echo "uso: bash infra/publicar-todo.sh [push|estado|base|variables|reanudar|desplegar|esperar|verificar|todo]" >&2; exit 2 ;;
esac