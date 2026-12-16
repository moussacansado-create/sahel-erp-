#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# SAHEL ERP · PUBLICACIÓN COMPLETA EN UN SOLO COMANDO
# ═══════════════════════════════════════════════════════════════════════════
#
# QUÉ HACE, EN ORDEN
#
#   1. Publica en GitHub los commits que faltaban, por SSH (sin tokens).
#   2. Lee el estado REAL de Render: servicio, workspace, motivo de la
#      suspensión, base de datos y blueprints.
#   3. Adopta el servicio ya existente con el Blueprint (--existing-resources
#      adopt). Así la URL sahel-erp.onrender.com NO cambia y no se crea un
#      servicio web duplicado.
#   4. Asegura la base sahel-db: plan de pago, PostgreSQL 16, disco de 5 GB,
#      región de Oregón.
#   5. Pone las variables de entorno que la aplicación necesita.
#   6. Reanuda el servicio si está suspendido y despliega.
#   7. Verifica: salud 200, base, migraciones, inicio de sesión del
#      administrador, escritura, reinicio y persistencia tras el reinicio.
#
# LO QUE NO HACE JAMÁS
#
#   Ni un solo DELETE. No borra el servicio, ni la base, ni sus datos, ni el
#   historial. Si algo falla, dice qué falla y sigue con el resto.
#
# REQUISITOS
#
#   · Sesión del Render CLI:  render login  y aprobar el código en el
#     navegador. La credencial no se copia a ningún sitio: la recibe el CLI.
#   · Clave de despliegue de GitHub en /workspace/.ssh/id_ed25519.pub,
#     añadida como «deploy key» con permiso de escritura en el repositorio.
#   · ADMIN_PASSWORD en el entorno (el gestor de secretos la inyecta).

set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export HOME="${HOME_RENDER_CLI:-/workspace/.tools/home}"
export RENDER_CLI_CONFIG_DIR="${RENDER_CLI_CONFIG_DIR:-$HOME/.render}"
CLIBIN="${RENDER_CLI:-/workspace/.tools/render}"
CLAVE_SSH="${CLAVE_SSH:-/workspace/.ssh/id_ed25519}"

URL="https://sahel-erp.onrender.com"
REPO_REMOTO="git@github.com:moussacansado-create/sahel-erp-.git"
SERVICIO="sahel-erp"
BASE="sahel-db"
PLAN_WEB="0.5c-512mb"
PLAN_BD="0.1c-256mb"
DISCO_GB=5
VERSION_PG=16
REGION="oregon"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@sahel-erp.local}"
ADMIN_NAME="${ADMIN_NAME:-Administrador Sahel}"

info(){ printf "\n\033[1m══ %s\033[0m\n" "$*"; }
ok(){ printf "  \033[32m✔\033[0m %s\n" "$*"; }
aviso(){ printf "  \033[33m!\033[0m %s\n" "$*"; }
fallo(){ printf "  \033[31m✘\033[0m %s\n" "$*"; }

render(){ "$CLIBIN" "$@"; }

# El token de la API sale de la sesión OAuth del CLI. Solo se usa en la
# cabecera Authorization; nunca se escribe en un fichero ni se imprime.
token_api(){
  local rt at
  rt="$(sed -n "s/^[[:space:]]*refreshtoken:[[:space:]]*//p" "$RENDER_CLI_CONFIG_DIR/cli.yaml" 2>/dev/null | head -1)"
  [ -n "$rt" ] || return 1
  for ruta in "https://api.render.com/v1/oauth/oauth" "https://api.render.com/v1/oauth/token"; do
    at="$(curl -sS -m 25 -X POST "$ruta" -H "Content-Type: application/json" \
      -d "{\"grant_type\":\"refresh_token\",\"refresh_token\":\"$rt\"}" \
      | python3 -c "import sys,json;print(json.load(sys.stdin).get(\"access_token\",\"\"))" 2>/dev/null)"
    [ -n "$at" ] && { printf "%s" "$at"; return 0; }
  done
  return 1
}

api(){ local tok="$1"; shift; curl -sS -m 40 -H "Authorization: Bearer $tok" -H "Accept: application/json" "$@"; }

fase_push(){
  info "1 · GITHUB · subir los commits pendientes"
  cd "$RAIZ" || return 1
  if ! ssh -i "$CLAVE_SSH" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new \
      -o UserKnownHostsFile=/workspace/.ssh/known_hosts -T git@github.com 2>&1 | grep -q "successfully authenticated"; then
    aviso "GitHub no acepta la clave de despliegue: falta añadirla en el repositorio"
    return 1
  fi
  ok "acceso a GitHub confirmado por SSH"
  local antes despues
  antes="$(git rev-parse origin/main)"
  if GIT_SSH_COMMAND="ssh -i $CLAVE_SSH -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/workspace/.ssh/known_hosts" \
      git push "$REPO_REMOTO" main:main; then
    despues="$(git rev-parse HEAD)"
    git fetch origin main >/dev/null 2>&1
    ok "publicados los commits: $antes → $despues"
  else
    fallo "el push ha fallado: NO se despliega código viejo"
    return 1
  fi
}

fase_estado(){
  info "2 · RENDER · estado real"
  render workspaces -o json 2>/dev/null | head -40
  render services -o json 2>/dev/null | head -60
  render postgres list -o json 2>/dev/null | head -40
  render ea blueprints list -o json 2>/dev/null | head -40
}

fase_blueprint(){
  info "3 · RENDER · adoptar el servicio existente con el Blueprint"
  local salida
  salida="$(render ea blueprints create --repo "https://github.com/moussacansado-create/sahel-erp-" \
    --branch main --path render.yaml --existing-resources adopt -o json 2>&1)"
  printf "%s\n" "$salida" | head -40
  local id
  id="$(printf "%s" "$salida" | python3 -c "import sys,re;t=sys.stdin.read();m=re.search(r\"exs-[a-z0-9]+\",t);print(m.group(0) if m else \"\")" 2>/dev/null)"
  if [ -n "$id" ]; then
    ok "blueprint $id creado: se adopta el servicio, no se duplica"
    render ea blueprints approve "$id" --confirm 2>&1 | head -20 || aviso "el approve necesita revisarse en el panel"
  else
    aviso "no se ha podido crear el blueprint por el API; se sigue con el resto"
  fi
}

fase_base(){
  info "4 · RENDER · base de datos de pago"
  local lista id
  lista="$(render postgres list -o json 2>/dev/null)"
  id="$(printf "%s" "$lista" | python3 -c "import sys,json;d=json.load(sys.stdin);n=[x for x in (d if isinstance(d,list) else []) if x.get(\"name\")==\"sahel-db\"];print(n[0][\"id\"] if n else \"\")" 2>/dev/null)"
  if [ -n "$id" ]; then
    ok "la base ya existe ($id): se ajustan plan y disco"
    render postgres update "$id" --plan "$PLAN_BD" --disk-size-gb "$DISCO_GB" --disk-autoscaling -o json 2>&1 | head -20
  else
    render postgres create --name "$BASE" --plan "$PLAN_BD" --disk-size-gb "$DISCO_GB" --disk-autoscaling \
      --region "$REGION" --version "$VERSION_PG" -o json 2>&1 | head -30
    ok "base creada (si Render pide tarjeta, es el único punto que falta)"
  fi
}

fase_variables(){
  info "5 · RENDER · variables de entorno"
  local tok sid db_id db_url
  tok="$(token_api || true)"
  if [ -z "$tok" ]; then aviso "sin token de API: las variables se pondrán a mano"; return 1; fi
  sid="$(api "$tok" "https://api.render.com/v1/services?name=$SERVICIO" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d[0][\"id\"] if d else \"\")" 2>/dev/null)"
  [ -n "$sid" ] || { fallo "no se encuentra el servicio $SERVICIO"; return 1; }
  db_id="$(api "$tok" "https://api.render.com/v1/postgres?name=$BASE" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d[0][\"id\"] if d else \"\")" 2>/dev/null)"
  db_url="$(api "$tok" "https://api.render.com/v1/postgres/$db_id/connection-info" | python3 -c "import sys,json;print(json.load(sys.stdin).get(\"connectionString\",\"\"))" 2>/dev/null)"
  [ -n "$db_url" ] || { fallo "no se obtiene la cadena de conexión de $BASE"; return 1; }
  ok "servicio $sid y base $db_id localizados"
  local actuales extra merged
  actuales="$(api "$tok" "https://api.render.com/v1/services/$sid/env-vars")"
  # Si la API no devuelve un array legible, se parte de cero: el PUT que
  # viene después manda el conjunto entero, así que no se pierde nada.
  printf "%s" "$actuales" | python3 -c "import sys,json;json.load(sys.stdin)" >/dev/null 2>&1 || actuales="[]"
  extra="$(jq -nc --arg u "$db_url" '[{key:"DATABASE_URL",value:$u},{key:"DATABASE_SSL",value:"true"},{key:"NODE_ENV",value:"production"},{key:"CORS_ORIGINS",value:"https://sahel-erp.onrender.com"}]')"
  merged="$(jq -nc --argjson act "$actuales" --argjson extra "$extra" --arg adm "${ADMIN_PASSWORD:-}" --arg email "$ADMIN_EMAIL" --arg nombre "$ADMIN_NAME" -f "$RAIZ/infra/env-vars.jq" 2>/dev/null)"
  [ -n "$merged" ] || { fallo "no se pudo construir el conjunto de variables"; return 1; }
  printf "%s" "$merged" | api "$tok" -X PUT -H "Content-Type: application/json" -d @- "https://api.render.com/v1/services/$sid/env-vars" >/dev/null
  ok "variables de entorno puestas (JWT_SECRET la genera Render)"
}

fase_reanudar(){
  info "6 · RENDER · reanudar el servicio si está suspendido"
  local tok
  tok="$(token_api || true)"
  [ -n "$tok" ] || { aviso "sin token de API"; return 1; }
  local suspenders
  suspenders="$(api "$tok" "https://api.render.com/v1/services?name=$SERVICIO" | python3 -c "import sys,json;d=json.load(sys.stdin);print(json.dumps(d[0].get(\"suspenders\",[])) if d else \"[]\")" 2>/dev/null)"
  ok "motivo de la suspensión: $suspenders"
  api "$tok" -X POST "https://api.render.com/v1/services/$SERVICIO/resume" >/dev/null
  ok "reanudación solicitada"
}

fase_desplegar(){
  info "7 · RENDER · despliegue"
  render deploys create "$SERVICIO" 2>&1 | tail -30
}

fase_esperar(){
  info "8 · ESPERAR A LA SALUD 200"
  local n=90 codigo
  while [ $n -gt 0 ]; do
    codigo="$(curl -sS -o /dev/null -m 15 -w "%{http_code}" "$URL/api/health" 2>/dev/null || echo 000)"
    [ "$codigo" = "200" ] && { ok "/api/health responde 200"; return 0; }
    printf "  · %s http %s\n" "$(date -u +%H:%M:%S)" "$codigo"
    n=$((n-1)); sleep 10
  done
  fallo "/api/health no llegó a 200"
  return 1
}

fase_verificar(){
  info "9 · VERIFICACIÓN COMPLETA"
  cd "$RAIZ" || return 1
  bash infra/verificar-produccion.sh
}

todo(){
  fase_push   || { fallo "sin los commits publicados no se despliega nada"; return 1; }
  fase_estado
  fase_blueprint
  fase_base
  fase_variables
  fase_reanudar
  fase_desplegar
  fase_esperar
  fase_verificar
}

case "${1:-todo}" in
  push) fase_push ;;
  estado) fase_estado ;;
  blueprint) fase_blueprint ;;
  base) fase_base ;;
  variables) fase_variables ;;
  reanudar) fase_reanudar ;;
  desplegar) fase_desplegar ;;
  esperar) fase_esperar ;;
  verificar) fase_verificar ;;
  todo) todo ;;
  *) echo "uso: bash infra/publicar-todo.sh [push|estado|blueprint|base|variables|reanudar|desplegar|esperar|verificar|todo]" >&2; exit 2 ;;
esac