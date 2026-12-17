#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
# VERIFICAR SAHEL ERP EN PRODUCCIÓN
# ═══════════════════════════════════════════════════════════════════════════
#
# ───────────────────────────────────────────────────────────────────────────
#
# QUÉ ES ESTE GUION
#
# La lista de comprobaciones del encargo, hecha de forma que se pueda repetir
# en cualquier momento. No es un informe: mira, comprueba y dice la verdad.
#
# ───────────────────────────────────────────────────────────────────────────
#
# CÓMO SE USA
#
#   # Solo mirar (no hace falta credencial ninguna):
#   bash infra/verificar-produccion.sh
#
#   # Mirar y además entrar:
#   ADMIN_PASSWORD='...' bash infra/verificar-produccion.sh
#
#   # Mirar, entrar y comprobar el estado en la API de Render:
#   RENDER_API_KEY='rnd_...' ADMIN_PASSWORD='...' bash infra/verificar-produccion.sh
#
# Con la clave de Render, además reinicia el servicio y comprueba que los datos
# siguen ahí después (el punto 6 de la lista).
#
# ───────────────────────────────────────────────────────────────────────────
#
# LO QUE NO HACE
#
# No toca la base de datos. No crea clientes ni pedidos reales. La única
# operación que escribe es un cliente de prueba con un nombre imposible de
# confundir, y se archiva al terminar. Archive no es borrar: el cliente sigue
# ahí, pero deja de aparecer en las listas.
#
# ───────────────────────────────────────────────────────────────────────────

set -uo pipefail

URL="${SAHEL_URL:-https://sahel-erp.onrender.com}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"
ADMIN_USER="${ADMIN_USER:-admin}"
RENDER_API_KEY="${RENDER_API_KEY:-}"
SERVICIO="${RENDER_SERVICIO:-sahel-erp}"

OK=0
FALLO=0
AVISO=0

linea() { echo ""; }
ok()   { OK=$((OK+1));     echo "  ✅ $1"; }
mal()  { FALLO=$((FALLO+1)); echo "  ❌ $1${2:+ — $2}"; }
aviso(){ AVISO=$((AVISO+1)); echo "  ⚠ $1"; }

echo "══════════════════════════════════════════════════════════════"
echo "  SAHEL ERP · VERIFICACIÓN EN PRODUCCIÓN"
echo "  ${URL}"
echo "══════════════════════════════════════════════════════════════"

# ── 1 · LA URL ORIGINAL FUNCIONA ────────────────────────────────────────────
linea
echo "▸ 1. La dirección original responde"
CODIGO="$(curl -sS -m 25 -o /tmp/sahel-v-salud.json -w '%{http_code}' "${URL}/api/health" 2>/dev/null)"
[ -z "${CODIGO}" ] && CODIGO="000"
CUERPO="$(head -c 300 /tmp/sahel-v-salud.json 2>/dev/null | tr -d '\n')"

if [ "${CODIGO}" = "200" ]; then
  ok "La salud devuelve 200"
else
  mal "La salud devuelve ${CODIGO}" "${CUERPO}"
fi

# ── 2 · POSTGRESQL RESPONDE ─────────────────────────────────────────────────
linea
echo "▸ 2. PostgreSQL responde"
if echo "${CUERPO}" | grep -q '"base":"ok"'; then
  ok "La salud dice que la base contesta"
else
  mal "La salud NO dice que la base conteste" "${CUERPO}"
fi

# ── 3 · SE PUEDE INICIAR SESIÓN ─────────────────────────────────────────────
linea
echo "▸ 3. Se puede iniciar sesión"
TOKEN=""
if [ -z "${ADMIN_PASSWORD}" ]; then
  aviso "Sin ADMIN_PASSWORD no se puede comprobar el inicio de sesión"
  aviso "(no hace falta que la mandes por el chat: es para este guion)"
else
  # La contraseña va por la entrada estándar, no por la línea de órdenes:
  # escrita en la línea de órdenes, cualquier proceso del servidor la ve.
  LOGIN=$(curl -sS -m 25 -X POST "${URL}/api/auth/login" \
    -H 'Content-Type: application/json' \
    --data-binary @- 2>/dev/null <<< "{\"username\":\"${ADMIN_USER}\",\"password\":\"${ADMIN_PASSWORD}\"}")
  TOKEN=$(echo "${LOGIN}" | python3 -c 'import json,sys; d=sys.stdin.read(); print(json.loads(d).get("access","") if d.strip().startswith("{") else "")' 2>/dev/null)
  if [ -n "${TOKEN}" ]; then
    ok "El administrador entra y recibe un token"
  else
    mal "El inicio de sesión no devuelve token" "$(echo "${LOGIN}" | head -c 160)"
  fi
fi

# ── 4 · APARECEN LOS USUARIOS Y LOS DATOS EXISTENTES ───────────────────────
linea
echo "▸ 4. Aparecen los usuarios y los datos"
if [ -n "${TOKEN}" ]; then
  USUARIOS=$(curl -sS -m 25 "${URL}/api/users" -H "Authorization: Bearer ${TOKEN}" 2>/dev/null)
  N=$(echo "${USUARIOS}" | python3 -c 'import json,sys; d=sys.stdin.read(); v=json.loads(d) if d.strip().startswith(("[","{")) else []; v=v if isinstance(v,list) else (v.get("data") or []); print(len(v))' 2>/dev/null)
  if [ "${N}" -gt 0 ] 2>/dev/null; then
    ok "Hay ${N} usuario(s) en el sistema"
  else
    mal "El listado de usuarios está vacío o no se puede leer"
  fi
  if echo "${USUARIOS}" | grep -q 'password_hash'; then
    mal "El listado de usuarios enseña el hash de la contraseña"
  else
    ok "El listado NO enseña contraseñas"
  fi

  YO=$(curl -sS -m 25 "${URL}/api/auth/me" -H "Authorization: Bearer ${TOKEN}" 2>/dev/null)
  if echo "${YO}" | grep -q '"permisos"'; then
    ok "Los permisos del usuario se leen bien"
  else
    mal "No se pueden leer los permisos del usuario"
  fi
else
  aviso "Sin sesión no se pueden comprobar los datos"
fi

# ── 5 · UNA OPERACIÓN DE PRUEBA CONTROLADA ──────────────────────────────────
linea
echo "▸ 5. Se puede crear y guardar una operación de prueba"
MARCA="$(date -u +%Y%m%d%H%M%S)"
NOMBRE="VERIFICACION ${MARCA}"
if [ -n "${TOKEN}" ]; then
  ALTA=$(curl -sS -m 25 -X POST "${URL}/api/customers" \
    -H "Authorization: Bearer ${TOKEN}" -H 'Content-Type: application/json' \
    -d "{\"name\":\"${NOMBRE}\"}" 2>/dev/null)
  CID=$(echo "${ALTA}" | python3 -c 'import json,sys; d=sys.stdin.read(); print(json.loads(d).get("id","") if d.strip().startswith("{") else "")' 2>/dev/null)
  if [ -n "${CID}" ]; then
    ok "Se crea un cliente de prueba (${NOMBRE})"
    LISTA=$(curl -sS -m 25 "${URL}/api/customers" -H "Authorization: Bearer ${TOKEN}" 2>/dev/null)
    if echo "${LISTA}" | grep -q "${NOMBRE}"; then
      ok "El cliente aparece en el listado"
    else
      mal "El cliente creado no aparece en el listado"
    fi
    echo "${CID}" > /tmp/sahel-v-cliente
  else
    mal "No se pudo crear el cliente de prueba" "$(echo "${ALTA}" | head -c 160)"
  fi
else
  aviso "Sin sesión no se puede probar la creación"
fi

# ── 6 · LOS DATOS SIGUEN AHÍ DESPUÉS DE UN REINICIO ─────────────────────────
linea
echo "▸ 6. Los cambios persisten después de reiniciar el servicio"
if [ -z "${TOKEN}" ]; then
  aviso "Sin sesión no se puede comprobar la persistencia"
elif [ -z "${RENDER_API_KEY}" ]; then
  aviso "Sin RENDER_API_KEY no se puede reiniciar el servicio desde aquí"
  aviso "(reinicia a mano en el panel de Render y vuelve a pasar este guion)"
else
  SID=$(curl -sS -m 25 -H "Authorization: Bearer ${RENDER_API_KEY}" \
    "https://api.render.com/v1/services" 2>/dev/null | \
    python3 -c "import json,sys; d=json.load(sys.stdin); s=[x.get('service',x) for x in d if x.get('service',x).get('name')=='$SERVICIO']; print(s[0]['id'] if s else '')" 2>/dev/null)
  if [ -z "${SID}" ]; then
    mal "No se encuentra el servicio ${SERVICIO} en Render"
  else
    echo "  · reiniciando el servicio ${SID}"
    curl -sS -m 30 -X POST -H "Authorization: Bearer ${RENDER_API_KEY}" \
      -H 'Content-Type: application/json' \
      "https://api.render.com/v1/services/${SID}/restart" >/dev/null 2>&1
    echo "  · esperando a que vuelva…"
    ESPERA=0
    while [ ${ESPERA} -lt 180 ]; do
      C=$(curl -sS -m 10 -o /dev/null -w '%{http_code}' "${URL}/api/health" 2>/dev/null)
      [ "${C}" = "200" ] && break
      sleep 5; ESPERA=$((ESPERA+5))
    done
    if [ "${C}" = "200" ]; then
      ok "El servicio vuelve después del reinicio"
      CID=$(cat /tmp/sahel-v-cliente 2>/dev/null)
      if [ -n "${CID}" ]; then
        LOGIN2=$(curl -sS -m 25 -X POST "${URL}/api/auth/login" \
          -H 'Content-Type: application/json' \
          --data-binary @- 2>/dev/null <<< "{\"username\":\"${ADMIN_USER}\",\"password\":\"${ADMIN_PASSWORD}\"}")
        T2=$(echo "${LOGIN2}" | python3 -c 'import json,sys; d=sys.stdin.read(); print(json.loads(d).get("access","") if d.strip().startswith("{") else "")' 2>/dev/null)
        LISTA2=$(curl -sS -m 25 "${URL}/api/customers" -H "Authorization: Bearer ${T2}" 2>/dev/null)
        if echo "${LISTA2}" | grep -q "${NOMBRE}"; then
          ok "El cliente de prueba SIGUE ahí después del reinicio"
        else
          mal "El cliente de prueba ha desaparecido tras el reinicio"
        fi
      fi
    else
      mal "El servicio no vuelve después del reinicio" "HTTP ${C}"
    fi
  fi
fi

# ── 7 · LOS MÓDULOS PRINCIPALES ABREN ───────────────────────────────────────
linea
echo "▸ 7. Los módulos principales responden"
if [ -n "${TOKEN}" ]; then
  # Las rutas REALES de la aplicación. Las de antes (/api/products, /api/stock…)
  # no existen: el catálogo es /api/items y el inventario es /api/inventory.
  for PAR in "customers:customers" "orders:orders" "products:items" "stock:inventory" \
             "cash:caja/sesiones" "purchases:purchases" "production:productions" \
             "deliveries:reparto" "commercial:comerciales/incidencias" "zones:mis-zonas" \
             "commissions:comisiones" "albaranes:albaranes" "history:inventory/movimientos"; do
    M="${PAR%%:*}"; R="${PAR#*:}"
    C=$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "${URL}/api/${R}" -H "Authorization: Bearer ${TOKEN}" 2>/dev/null)
    if [ "${C}" = "200" ] || [ "${C}" = "403" ]; then
      ok "${M} (/api/${R}) → HTTP ${C}"
    else
      mal "${M} (/api/${R}) → HTTP ${C}"
    fi
  done
else
  aviso "Sin sesión no se pueden comprobar los módulos"
fi

# ── 8 · EL ESTADO EN RENDER ──────────────────────────────────────────────────
linea
echo "▸ 8. El estado en Render"
if [ -z "${RENDER_API_KEY}" ]; then
  aviso "Sin RENDER_API_KEY no se puede mirar el estado de la cuenta"
else
  curl -sS -m 25 -H "Authorization: Bearer ${RENDER_API_KEY}" \
    "https://api.render.com/v1/services" 2>/dev/null | \
    python3 -c "
import json,sys
d=json.load(sys.stdin)
for x in d:
    s=x.get('service',x); sd=s.get('serviceDetails',{})
    print(f\"  · {s.get('name')} [{s.get('type')}] plan={sd.get('plan')} url={sd.get('url')}\")
    print(f\"      suspendido={s.get('suspended')} motivo={','.join(s.get('suspenders') or [])}\")
" 2>/dev/null
  curl -sS -m 25 -H "Authorization: Bearer ${RENDER_API_KEY}" \
    "https://api.render.com/v1/postgres" 2>/dev/null | \
    python3 -c "
import json,sys
d=json.load(sys.stdin)
items=d if isinstance(d,list) else d.get("data",[])
for x in items:
    b=x.get('postgres',x)
    print(f\"  · {b.get('name')} plan={b.get('plan')} estado={b.get('status')} version={b.get('version')} disco={(b.get('disk') or {}).get('sizeGB')}GB region={b.get('region')}\")
" 2>/dev/null
fi

# ── 9 · LIMPIEZA DE LA OPERACIÓN DE PRUEBA ──────────────────────────────────
linea
echo "▸ 9. Se archiva el cliente de prueba (no se borra: archivar no es borrar)"
if [ -n "${TOKEN}" ] && [ -s /tmp/sahel-v-cliente ]; then
  CID=$(cat /tmp/sahel-v-cliente)
  ARCH=$(curl -sS -m 25 -X POST "${URL}/api/customers/${CID}/archivar" \
    -H "Authorization: Bearer ${TOKEN}" -H 'Content-Type: application/json' \
    -d '{"motivo":"verificacion automatica"}' 2>/dev/null)
  if echo "${ARCH}" | grep -qE '"(id|archived)"|archivado'; then
    ok "El cliente de prueba queda archivado"
  else
    aviso "No se pudo archivar el cliente de prueba (${ARCH} | head -c 120)"
  fi
else
  aviso "No hay cliente de prueba que archivar"
fi

# ── RESUMEN ──────────────────────────────────────────────────────────────────
linea
echo "══════════════════════════════════════════════════════════════"
echo "  RESULTADO: ${OK} correctas, ${FALLO} fallidas, ${AVISO} avisos"
echo "══════════════════════════════════════════════════════════════"

if [ "${FALLO}" -gt 0 ]; then exit 1; fi
exit 0