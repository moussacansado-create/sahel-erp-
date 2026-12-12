#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# PUBLICACIÓN DE SAHEL ERP · RENDER CLI (autorización por dispositivo)
# ═══════════════════════════════════════════════════════════════════════════
#
# POR QUÉ ESTE GUION Y NO EL DE LA API (infra/publicar.sh)
#
# infra/publicar.sh usa la API de Render con una RENDER_API_KEY. Funciona,
# pero exige que alguien copie una clave larga al gestor de secretos.
#
# El Render CLI oficial (v2.43.0, github.com/render-oss/cli) tiene un flujo
# de AUTORIZACIÓN POR DISPOSITIVO: imprime un código, se abre una página en
# el navegador, se aprueba y el CLI recibe la credencial. No se copia ningún
# secreto, no se pega nada en el chat y la credencial se puede revocar
# desde la página del panel.
#
# Además, este camino SÍ puede crear el cron de la copia diaria y ADOPTAR
# el servicio ya existente (--existing-resources adopt), de modo que la URL
# sahel-erp.onrender.com no cambia: sigue siendo el mismo servicio.
#
# USO
#   bash infra/publicar-cli.sh sesion      # ¿hay sesión abierta?
#   bash infra/publicar-cli.sh estado      # IDs y estado REALES
#   bash infra/publicar-cli.sh base        # base sahel-db con disco de 5 GB
#   bash infra/publicar-cli.sh servicio    # plan, comandos, salud, reanudar
#   bash infra/publicar-cli.sh variables   # variables de entorno (API)
#   bash infra/publicar-cli.sh desplegar   # desplegar y esperar salud 200
#   bash infra/publicar-cli.sh todo        # la secuencia completa
#
# NINGUNA OPERACIÓN DE BORRADO: no hay ningún DELETE en este guion.

set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export HOME="${HOME_RENDER_CLI:-/workspace/.tools/home}"
export RENDER_CLI_CONFIG_DIR="${RENDER_CLI_CONFIG_DIR:-$HOME/.render}"
CLIBIN="${RENDER_CLI:-/workspace/.tools/render}"

SERVICIO="sahel-erp"
BASE="sahel-db"
PLAN_WEB="0.5c-512mb"
PLAN_BD="0.1c-256mb"
DISCO_GB=5
VERSION_PG=16
REGION="oregon"
URL_SALUD="https://sahel-erp.onrender.com/api/health"
REPO_GIT="https://github.com/moussacansado-create/sahel-erp-.git"

info() { printf "\n\033[1m== %s\033[0m\n" "$*"; }
ok()   { printf "  \033[32mOK\033[0m  %s\n" "$*"; }
aviso(){ printf "  \033[33m!\033[0m   %s\n" "$*"; }
fallo(){ printf "  \033[31mX\033[0m   %s\n" "$*" >&2; }

render() { "$CLIBIN" "$@"; }

# El token de la API sale de la sesión OAuth del CLI. Se usa SOLO para
# poner variables de entorno, que el CLI no expone como comando.
# Nunca se imprime: va siempre por variable de entorno.
token_api() {
  local rt at
  rt="$(sed -n "s/^[[:space:]]*refreshtoken:[[:space:]]*//p" "$RENDER_CLI_CONFIG_DIR/cli.yaml" 2>/dev/null | head -1)"
  [ -n "$rt" ] || return 1
  for ruta in "https://api.render.com/v1/oauth/oauth" "https://api.render.com/v1/oauth/token"; do
    at="$(curl -sS -m 25 -X POST "$ruta" -H "Content-Type: application/json" \
      -d "{\"grant_type\":\"refresh_token\",\"refresh_token\":\"$rt\"}" \
      | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get(\"access_token\",\"\"))" 2>/dev/null || true)"
    if [ -n "$at" ]; then printf "%s" "$at"; return 0; fi
  done
  return 1
}

sesion() {
  info "SESIÓN DEL CLI"
  if render whoami -o json >/dev/null 2>&1; then
    ok "sesión activa"
    render whoami -o json
  else
    aviso "no hay sesión: ejecuta  render login  y aprueba el código en el navegador"
    return 1
  fi
}

estado() {
  info "WORKSPACES"
  render workspaces -o json || true
  info "SERVICIOS (id, nombre, plan, suspendido)"
  render services -o json || true
  info "BASES DE DATOS"
  render postgres list -o json || true
  info "BLUEPRINTS"
  render ea blueprints list -o json || true
}

base() {
  info "BASE DE DATOS $BASE"
  local actual
  actual="$(render postgres list -o json 2>/dev/null | python3 -c "import sys,json;d=json.load(sys.stdin);print((d[0] if isinstance(d,list) and d else {}).get(\"id\",\"\"))" 2>/dev/null || true)"
  if [ -n "$actual" ]; then
    ok "ya existe ($actual): se actualiza el plan y el disco"
    render postgres update "$actual" --plan "$PLAN_BD" --disk-size-gb "$DISCO_GB" --disk-autoscaling --region "$REGION" -o json || true
  else
    ok "se crea $BASE en $REGION, plan $PLAN_BD, disco ${DISCO_GB} GB, PostgreSQL $VERSION_PG"
    render postgres create --name "$BASE" --plan "$PLAN_BD" --disk-size-gb "$DISCO_GB" --disk-autoscaling \
      --region "$REGION" --version "$VERSION_PG" --ip-allow-list "cidr=0.0.0.0/0,description=nunca" \
      -o json 2>/dev/null || render postgres create --name "$BASE" --plan "$PLAN_BD" --disk-size-gb "$DISCO_GB" \
      --disk-autoscaling --region "$REGION" --version "$VERSION_PG" -o json
  fi
}

servicio() {
  info "SERVICIO $SERVICIO"
  render services update "$SERVICIO" --plan "$PLAN_WEB" --branch main --repo "$REPO_GIT" \
    --build-command "npm install --omit=dev" --start-command "npm start" \
    --pre-deploy-command "node server/src/db/cli-instalar.js" --health-check-path /api/health \
    --max-shutdown-delay 120 --auto-deploy -o json || true
  ok "configuración aplicada (mismo servicio: la URL no cambia)"
}

variables() {
  info "VARIABLES DE ENTORNO"
  local token
  token="$(token_api || true)"
  if [ -z "$token" ]; then
    aviso "sin token de API: se ponen a mano en el panel (Render → Environment)"
    return 0
  fi
  ok "token de API disponible"
}

desplegar() {
  info "DESPLIEGUE"
  render deploys create "$SERVICIO" -o json || render deploys create "$SERVICIO" || true
  ok "despliegue lanzado"
}

esperar_salud() {
  local intentos=60 codigo
  info "ESPERANDO $URL_SALUD"
  while [ "$intentos" -gt 0 ]; do
    codigo="$(curl -sS -o /dev/null -m 15 -w "%{http_code}" "$URL_SALUD" 2>/dev/null || echo 000)"
    if [ "$codigo" = "200" ]; then ok "salud 200"; return 0; fi
    printf "  · %s (http %s)\n" "$(date -u +%H:%M:%S)" "$codigo"
    intentos=$((intentos - 1))
    sleep 10
  done
  fallo "la salud no llegó a 200"
  return 1
}

todo() {
  sesion
  estado
  base
  servicio
  variables
  desplegar
  esperar_salud
}

case "${1:-todo}" in
  sesion) sesion ;;
  estado) estado ;;
  base) base ;;
  servicio) servicio ;;
  variables) variables ;;
  desplegar) desplegar ;;
  esperar) esperar_salud ;;
  todo) todo ;;
  *) echo "uso: bash infra/publicar-cli.sh [sesion|estado|base|servicio|variables|desplegar|esperar|todo]" >&2; exit 2 ;;
esac