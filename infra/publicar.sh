#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
# PUBLICAR SAHEL ERP: GIT + RENDER
# ═══════════════════════════════════════════════════════════════════════════
#
# QUÉ HACE, EN ORDEN
#
#   1 · Sube los commits a `main` (sin dejar la credencial en ningún sitio).
#   2 · Lee el estado REAL del servicio `sahel-erp` en Render.
#   3 · Reanuda el servicio si está suspendido —es lo que pone «This service has
#      been suspended» en la web—, y lo sube a plan de pago.
#   4 · Crea `sahel-db` en plan de pago con disco de 5 GB, si no existe.
#   5 · Conecta la base al servicio y pone las variables de entorno.
#   6 · Lanza un despliegue y espera a que termine.
#   7 · Verifica en la URL de siempre: salud, login y persistencia.
#
# ─────────────────────────────────────────────────────────────────────────────
#
# CÓMO SE USA
#
#   # Ver lo que haría, sin tocar nada:
#   bash infra/publicar.sh --simular
#
#   # Publicar de verdad:
#   RENDER_API_KEY='rnd_...' GITHUB_TOKEN='ghp_...' ADMIN_PASSWORD='...' \
#     bash infra/publicar.sh
#
# Las credenciales vienen del entorno (o del gestor de secretos), NUNCA de un
# fichero del repositorio ni de un argumento: los argumentos quedan en el
# historial del proceso.
#
# ─────────────────────────────────────────────────────────────────────────────
#
# LO QUE NO HACE, Y POR QUÉ
#
#   · No borra nada. Ni la base, ni el servicio, ni ningún despliegue.
#   · No cambia la URL. El servicio se llama `sahel-erp` y por eso su
#     dirección sigue siendo sahel-erp.onrender.com.
#   · No imprime ni guarda ningún secreto: la clave se va en la cabecera y
#     la contraseña del administrador, en el cuerpo de una llamada.
#
# ─────────────────────────────────────────────────────────────────────────────

set -uo pipefail

# La URL de la API se puede cambiar para probarlo contra un simulador.
API="${RENDER_API_URL:-https://api.render.com/v1}"
SERVICIO="${RENDER_SERVICIO:-sahel-erp}"
BASE_NOMBRE="${RENDER_BASE:-sahel-db}"
REPO="${RENDER_REPO:-https://github.com/moussacansado-create/sahel-erp-}"
RAMA="${RENDER_RAMA:-main}"
PLAN_WEB="${RENDER_PLAN_WEB:-0.5c-512mb}"
PLAN_BD="${RENDER_PLAN_BD:-0.1c-256mb}"
DISCO_GB="${RENDER_DISCO_GB:-5}"
REGION="${RENDER_REGION:-oregon}"
PGVERSION="${RENDER_PG_VERSION:-16}"
URL="${SAHEL_URL:-https://sahel-erp.onrender.com}"

SIMULAR=0
[ "${1:-}" = "--simular" ] && SIMULAR=1

ok()    { echo "  ✅ $1"; }
mal()   { echo "  ❌ $1${2:+ — $2}"; }
aviso() { echo "  ⚠ $1"; }
paso()  { echo ""; echo "▸ $1"; }

# ── La API de Render, en una función ──
render() {
  local metodo="$1" ruta="$2" cuerpo="${3:-}"
  if [ -n "$cuerpo" ]; then
    curl -sS -m 90 -X "$metodo" \
      -H "Authorization: Bearer ${RENDER_API_KEY}" \
      -H 'Content-Type: application/json' \
      -d "$cuerpo" "${API}${ruta}"
  else
    curl -sS -m 90 -X "$metodo" \
      -H "Authorization: Bearer ${RENDER_API_KEY}" "${API}${ruta}"
  fi
}

echo "══════════════════════════════════════════════════════════════"
echo "  SAHEL ERP · PUBLICACIÓN"
echo "══════════════════════════════════════════════════════════════"
# ─────────────────────────────────────────────────────────────────────────────
# 0 · LO QUE HACE FALTA
# ─────────────────────────────────────────────────────────────────────────────
paso '0. Lo que hace falta'

FALTA=0
[ -n "${RENDER_API_KEY:-}" ] || { mal "Falta RENDER_API_KEY"; FALTA=1; }
[ -n "${GITHUB_TOKEN:-}" ] || { mal "Falta GITHUB_TOKEN"; FALTA=1; }
if [ -z "${ADMIN_PASSWORD:-}" ]; then
  aviso 'Sin ADMIN_PASSWORD el servicio arrancará pero no habrá administrador (se crea en el primer arranque)'
fi
if [ "${FALTA}" -ne 0 ]; then
  echo ''
  echo ""
  echo "  La clave de API de Render:"
  echo "     Panel → Settings → API Keys → Create API Key"
  echo ""
  echo "  El token de GitHub (con permiso contents=write sobre el repositorio):"
  echo "     GitHub → Settings → Developer settings → Personal access tokens"
  echo ""
  echo "  Y se guardan en el gestor de secretos, NO en el chat:"
  echo "     secret create --name=RENDER_API_KEY --value=..."
  echo "     secret create --name=GITHUB_TOKEN  --value=..."
  # NUNCA se imprimen los valores: aquí solo se dice de dónde se leen.
  # Un valor de credencial escrito en un registro es un valor quemado.
  echo "  (después yo los leo del entorno; sus valores no se imprimen nunca)"
  exit 1
fi
ok "Las credenciales están"

cd "$(dirname "$0")/.." || exit 1

# ─────────────────────────────────────────────────────────────────────────────
# 1 · GIT
# ─────────────────────────────────────────────────────────────────────────────
paso '1. Los commits a main'

if [ "${SIMULAR}" = "1" ]; then
  ok 'SIMULADO: no se toca nada'
else
  ASKPASS="$(mktemp)"
  trap 'rm -f "${ASKPASS}"' EXIT
  cat > "${ASKPASS}" <<'FINAL_SH'
#!/bin/sh
case "$1" in
  *sername*) echo 'x-access-token' ;;
  *assword*) echo "$GITHUB_TOKEN" ;;
esac
FINAL_SH
  chmod 700 "${ASKPASS}"
  if GIT_ASKPASS="${ASKPASS}" GIT_TERMINAL_PROMPT=0 git push origin "${RAMA}" 2>&1 | tail -3 | sed "s/^/     /"; then
    ok "Push a ${RAMA} hecho"
  else
    mal "No se ha podido subir a ${RAMA}"
    echo ''
    echo '  Se para aquí a propósito.'
    echo '  El código que hay en GitHub es el VIEJO: sin el instalador'
    echo '  arreglado y sin las migraciones 081 y 082. Desplegarlo ahora'
    echo '  dejaría el servicio con el esquema viejo y sin base nueva,'
    echo '  que es peor que no desplegar. Se arregla el token y se repite.'
    exit 1
  fi
fi

# ─────────────────────────────────────────────────────────────────────────────
# 2 · EL ESTADO REAL
# ─────────────────────────────────────────────────────────────────────────────
paso '2. El estado real en Render'

SERVICIOS="$(render GET /services)"
if echo "${SERVICIOS}" | head -c 200 | grep -q "Unauthorized"; then
  mal 'La clave de Render no vale (401). Comprueba que es la clave de API y que no ha caducado.'
  exit 1
fi

SERVICE_ID="$(echo "${SERVICIOS}" | jq -r --arg n "${SERVICIO}" '.[] | select(.name==$n) | .id' | head -1)"
if [ -z "${SERVICE_ID}" ]; then
  mal "No encuentro el servicio ${SERVICIO}"
  exit 1
fi

ESTADO="$(echo "${SERVICIOS}" | jq -r --arg n "${SERVICIO}" '.[] | select(.name==$n) | .suspended')"
PLAN_ACTUAL="$(echo "${SERVICIOS}" | jq -r --arg n "${SERVICIO}" '.[] | select(.name==$n) | (.serviceDetails.plan // "?")')"
# El workspace es el DEL SERVICIO, no el primero de la lista: si la cuenta
# tiene varios, la base tiene que ir al mismo que el servicio.
WORKSPACE_ID="$(echo "${SERVICIOS}" | jq -r --arg n "${SERVICIO}" '.[] | select(.name==$n) | .ownerId')"
# POR QUÉ SE LEE `suspenders`: es el motivo por el que Render lo tiene parado,
# y sin él no se sabe si es falta de pago, límites de uso o un problema del
# despliegue. Se imprime porque es la diferencia entre «se reactiva» y
#«se reactiva y vuelve a caerse».
SUSPENDERS="$(echo "${SERVICIOS}" | jq -r --arg n "${SERVICIO}" '.[] | select(.name==$n) | (.suspenders // [] | join(", "))')"
ok "El servicio ${SERVICIO} existe (${SERVICE_ID})"
ok "Suspendido: ${ESTADO} · Plan: ${PLAN_ACTUAL}"
[ -n "${SUSPENDERS}" ] && ok "Motivo de la suspensión: ${SUSPENDERS}"
ok "Workspace: ${WORKSPACE_ID}"

# ─────────────────────────────────────────────────────────────────────────────
# 3 · EL BLUEPRINT
# ─────────────────────────────────────────────────────────────────────────────
paso '3. El Blueprint'

# Un Blueprint Instance creado en el panel queda ligado al repositorio. Si
# existe, el `render.yaml` es la fuente de la verdad: el push a `main` dispara
# la sincronización y el blueprint CREA O ADOPTA lo que declara, con sus mismos
# nombres. Por eso NO se crea nada a mano cuando hay blueprint: crear la base
# aparte y luego aplicar el blueprint sería justo la forma de duplicarla.
BLUEPRINTS="$(render GET /blueprints)"
BP_ID="$(echo "${BLUEPRINTS}" | jq -r --arg r "${REPO}" '.[] | select(.repo==$r) | .id' | head -1)"
CON_BP=0
if [ -n "${BP_ID}" ]; then
  CON_BP=1
  ok "Hay un Blueprint para este repositorio (${BP_ID})"
  if [ "${SIMULAR}" = "1" ]; then
    ok "SIMULADO: se apuntaría a render.yaml en ${RAMA}, con sincronización automática"
    ok "SIMULADO: el blueprint crearía o adoptaría sahel-db (disco 5 GB, PostgreSQL 16) y la tarea programada de la copia"
  else
    render PATCH "/blueprints/${BP_ID}" "$(jq -nc --arg rama "${RAMA}" '{path:"render.yaml", branch:$rama, autoSync:true}')" >/dev/null
    ok "Apuntado a render.yaml en ${RAMA}, con sincronización automática"
    ok "El push de antes ya ha pedido la sincronización: el blueprint se lleva la base con disco y la tarea de la copia"
  fi
else
  aviso 'No hay Blueprint para este repositorio: la base se creará aquí, y la tarea programada de la copia habrá que crearla en el panel (New Blueprint Instance)'
fi

# ─────────────────────────────────────────────────────────────────────────────
# 4 · LA BASE DE DATOS
# ─────────────────────────────────────────────────────────────────────────────
paso '4. La base de datos'

BASES="$(render GET /postgres)"
POSTGRES_ID="$(echo "${BASES}" | jq -r --arg n "${BASE_NOMBRE}" '.[] | select(.name==$n) | .id' | head -1)"

if [ "${CON_BP}" = "1" ]; then
  # La crea el blueprint. Aquí solo se espera a que aparezca, y si no aparece
  # se avisa en vez de inventarse un id.
  for i in $(seq 1 30); do
    if [ -n "${POSTGRES_ID}" ]; then break; fi
    sleep 10
    BASES="$(render GET /postgres)"
    POSTGRES_ID="$(echo "${BASES}" | jq -r --arg n "${BASE_NOMBRE}" '.[] | select(.name==$n) | .id' | head -1)"
  done
  if [ -n "${POSTGRES_ID}" ]; then
    ok "${BASE_NOMBRE} está (${POSTGRES_ID}) — la ha puesto el blueprint"
  else
    mal "${BASE_NOMBRE} no aparece: mira en el panel si el blueprint se ha sincronizado"
  fi
elif [ -z "${POSTGRES_ID}" ]; then
  if [ "${SIMULAR}" = "1" ]; then
    ok "SIMULADO: se crearía ${BASE_NOMBRE} (${PLAN_BD}, disco ${DISCO_GB} GB, PostgreSQL ${PGVERSION})"
  else
    NUEVA="$(render POST /postgres "$(jq -nc --arg n "${BASE_NOMBRE}" --arg p "${PLAN_BD}" --arg o "${WORKSPACE_ID}" --arg v "${PGVERSION}" --arg r "${REGION}" --argjson d "${DISCO_GB}" '{name:$n, plan:$p, ownerId:$o, version:$v, region:$r, diskSizeGB:$d, databaseName:"sahel", ipAllowList:[], enableDiskAutoscaling:true}')")"
    POSTGRES_ID="$(echo "${NUEVA}" | jq -r '.id // empty')"
    if [ -n "${POSTGRES_ID}" ]; then
      ok "Creada ${BASE_NOMBRE} (${POSTGRES_ID})"
    else
      mal 'No se ha podido crear la base'
      echo "${NUEVA}" | head -c 400
      exit 1
    fi
  fi
else
  ok "${BASE_NOMBRE} ya existe (${POSTGRES_ID}) — no se toca"
fi

# ─────────────────────────────────────────────────────────────────────────────
# 5 · LAS VARIABLES Y EL PLAN
# ─────────────────────────────────────────────────────────────────────────────
paso '5. Variables de entorno y plan'

if [ "${SIMULAR}" = "1" ]; then
  ok 'SIMULADO: se pondrían ADMIN_PASSWORD, ADMIN_EMAIL y ADMIN_NAME, sin pisar las que ya haya'
  ok "SIMULADO: el servicio pasaría a ${PLAN_WEB} con la salud en /api/health"
else
  # EL PUT DE VARIABLES REEMPLAZA EL CONJUNTO ENTERO. Por eso primero se leen
  # las que hay, se añaden las del administrador y se manda todo junto: si se
  # mandara solo las nuevas, se perderían el DATABASE_URL y el JWT_SECRET que
  # pone el blueprint, y el servicio se quedaría sin base.
  ACTUALES="$(render GET "/services/${SERVICE_ID}/env-vars")"
  EXTRA=""
  if [ "${CON_BP}" != "1" ]; then
    CONEXION="$(render GET "/postgres/${POSTGRES_ID}/connection-info" | jq -r '.connectionString // .internalConnectionString // empty')"
    if [ -z "${CONEXION}" ]; then
      mal 'No he podido leer la cadena de conexión de la base'
      exit 1
    fi
    JWT="$(openssl rand -hex 32)"
    EXTRA="$(jq -nc --arg db "${CONEXION}" --arg jwt "${JWT}" --arg url "${URL}" '[{key:"NODE_ENV",value:"production"},{key:"JWT_SECRET",value:$jwt},{key:"DATABASE_URL",value:$db},{key:"DATABASE_SSL",value:"true"},{key:"CORS_ORIGINS",value:$url}]')"
  fi
  ENTORNO="$(jq -nc --argjson act "${ACTUALES:-[]}" --argjson extra "${EXTRA:-[]}" --arg adm "${ADMIN_PASSWORD:-}" --arg email "${ADMIN_EMAIL:-}" --arg nombre "${ADMIN_NAME:-Administrador}" -f infra/env-vars.jq)"
  if [ -z "${ENTORNO}" ]; then
    mal 'No he podido preparar las variables de entorno'
    exit 1
  fi
  RESPUESTA="$(render PUT "/services/${SERVICE_ID}/env-vars" "${ENTORNO}")"
  if echo "${RESPUESTA}" | head -c 300 | grep -qiE '"(error|message)"'; then
    mal 'Render no ha aceptado las variables de entorno'
    echo "${RESPUESTA}" | head -c 300
    exit 1
  fi
  ok 'Variables de entorno puestas (las del administrador y las que ya había, sin pisar ninguna)'

  CAMBIO="$(jq -nc --arg repo "${REPO}" --arg rama "${RAMA}" --arg plan "${PLAN_WEB}" \
    '{repo:$repo, branch:$rama, autoDeployTrigger:"commit", serviceDetails:{plan:$plan, healthCheckPath:"/api/health", maxShutdownDelaySeconds:120}}')"
  render PATCH "/services/${SERVICE_ID}" "${CAMBIO}" >/dev/null
  ok "Servicio en plan ${PLAN_WEB}, salud en /api/health"
fi

# ─────────────────────────────────────────────────────────────────────────────
# 5 · REANUDAR
# ─────────────────────────────────────────────────────────────────────────────
paso '6. Reanudar el servicio'

if [ "${SIMULAR}" = "1" ]; then
  ok 'SIMULADO: se reanudaría el servicio y se dispararía un despliegue'
else
  if [ "${ESTADO}" = "suspended" ]; then
    render POST "/services/${SERVICE_ID}/resume" >/dev/null
    ok 'Se ha pedido reanudar el servicio'
  else
    ok 'El servicio no estaba suspendido'
  fi
  render POST "/services/${SERVICE_ID}/deploys" '{}' >/dev/null
  ok 'Despliegue lanzado'
fi

# ─────────────────────────────────────────────────────────────────────────────
# 6 · VERIFICAR
# ─────────────────────────────────────────────────────────────────────────────
paso '7. Verificar en la URL de siempre'

if [ "${SIMULAR}" = "1" ]; then
  echo '  SIMULADO: aquí se ejecutaría infra/verificar-produccion.sh'
  exit 0
fi

CODIGO="000"
for i in $(seq 1 40); do
  CODIGO="$(curl -sS -m 25 -o /tmp/sahel-p-salud.json -w '%{http_code}' "${URL}/api/health" 2>/dev/null)"
  if [ "${CODIGO}" = "200" ]; then
    ok "La salud responde 200 (intento ${i})"
    break
  fi
  echo "     … todavía no (${CODIGO}), esperando"
  sleep 15
done

if [ "${CODIGO}" != "200" ]; then
  mal "La salud no llega a 200 (último código: ${CODIGO})"
  echo '     Revisa el registro del despliegue en el panel de Render.'
  exit 1
fi

bash infra/verificar-produccion.sh

