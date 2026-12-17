# INFORME DE PUBLICACIÓN · Sahel ERP

**17 de diciembre de 2026, 00:32 UTC — PUBLICADO Y VERIFICADO**

---

## 1 · ESTADO FINAL

| | |
|---|---|
| **URL** | **https://sahel-erp.onrender.com** — la original, sin cambios |
| **Servicio** | `sahel-erp` · `srv-db80bptg1s2s738i2u00` · plan `0.5c-512mb` · oregon · **activo** (`not_suspended`) |
| **PostgreSQL** | `sahel-db` · `dpg-dchinuhksfps7399k2m0-a` · `0.1c-256mb` · **PostgreSQL 16** · **disco 5 GB** con autoescalado · oregon · `available` · sin acceso externo |
| **Salud** | `GET /api/health` → **HTTP 200** `{"ok":true,"service":"cleansahel-erp","base":"ok"}` |
| **Sesión del administrador** | Entra y recibe token; `/api/auth/me` y `/api/permissions` responden 200 |
| **Persistencia** | Cliente creado, **servicio reiniciado**, y el cliente **sigue ahí** con los mismos datos |
| **Módulos** | Los **13** comprobados responden **HTTP 200** |
| **Verificación oficial** | `infra/verificar-produccion.sh`: **24 correctas, 0 fallidas, 0 avisos** |
| **Coste** | 7,00 $ (web) + 7,52 $ (base con disco) = **14,52 $/mes**, dentro del techo aprobado |

---

## 2 · QUÉ SE HA HECHO PARA QUE FUNCIONARA

### 2.1 · La causa de la caída

1. **La base anterior fue borrada por Render** al caducar el plan gratuito
   (instancia `dpg-db503sbrljhs73bugiv0-a`, base `sahel_8eil`). No es
   recuperable: Render no guarda copia de una instancia eliminada.
2. **El comando de compilación estaba roto**: descargaba un `.tar.gz` de una
   URL con firma caducada (del 27-10-2026). De ahí los cuatro `build_failed`
   seguidos y el `stuck_crashlooping`.
3. **Las variables eran las viejas**: `DATABASE_URL` apuntaba a la instancia
   muerta y la `ADMIN_PASSWORD` tenía 8 caracteres.
4. **La cuenta estaba suspendida por facturación**, que es lo que impedía
   crear recursos de pago y reanudar.

### 2.2 · Lo corregido

| Dónde | Qué |
|---|---|
| Servicio | `buildCommand`: `npm install --omit=dev` (antes, el tarball caducado) |
| Servicio | `preDeployCommand`: `node server/src/db/cli-instalar.js` (migraciones antes de arrancar) |
| Servicio | `healthCheckPath`: `/api/health` · `maxShutdownDelaySeconds`: 120 |
| Servicio | `DATABASE_URL` → **cadena interna** de la base nueva (la externa no vale: `ipAllowList` está vacía) |
| Servicio | `ADMIN_PASSWORD` y `JWT_SECRET` **nuevos y generados**; `NODE_ENV`, `DATABASE_SSL`, `CORS_ORIGINS`, `ADMIN_EMAIL`, `ADMIN_NAME` |
| Base | Creada `sahel-db` con disco de 5 GB y autoescalado, PostgreSQL 16, Oregón |
| Base | **Credenciales rotadas**: el usuario `sahel_app` sustituye al que se había quedado a la vista |
| Código | `server/src/config/index.js`: en producción **no se arranca sin `DATABASE_URL`** (antes podía usar PGlite, una base simulada en un fichero) |
| Guiones | `infra/verificar-produccion.sh`: rutas reales de la API (`/api/items` y no `/api/products`), y lectura correcta del envoltorio `{"service": {...}}` de Render |
| GitHub | 42 commits publicados: de `c383f5c` a `f341199` |

### 2.3 · Lo que dicen los logs del arranque en producción

```
> cleansahel-erp@0.1.0 start
> node server/src/index.js

▸ comprobando el esquema…
▸ 68 secuencias realineadas
▸ verificando datos del sistema…
▸ limpiando sesiones caducadas…

✓ CleanSahel ERP escuchando en el puerto 10000
  entorno : production
  base    : PostgreSQL de servidor
```

---

## 3 · VERIFICACIÓN EN PRODUCCIÓN (24 / 24)

```
▸ 1. La dirección original responde
  ✅ La salud devuelve 200
▸ 2. PostgreSQL responde
  ✅ La salud dice que la base contesta
▸ 3. Se puede iniciar sesión
  ✅ El administrador entra y recibe un token
▸ 4. Aparecen los usuarios y los datos
  ✅ Hay 1 usuario(s) en el sistema
  ✅ El listado NO enseña contraseñas
  ✅ Los permisos del usuario se leen bien
▸ 5. Se puede crear y guardar una operación de prueba
  ✅ Se crea un cliente de prueba (VERIFICACION 20261217003002)
  ✅ El cliente aparece en el listado
▸ 6. Los cambios persisten después de reiniciar el servicio
  ✅ El servicio vuelve después del reinicio
  ✅ El cliente de prueba SIGUE ahí después del reinicio
▸ 7. Los módulos principales responden
  ✅ customers (/api/customers) · orders (/api/orders) · products (/api/items)
  ✅ stock (/api/inventory) · cash (/api/caja/sesiones) · purchases (/api/purchases)
  ✅ production (/api/productions) · deliveries (/api/reparto)
  ✅ commercial (/api/comerciales/incidencias) · zones (/api/mis-zonas)
  ✅ commissions (/api/comisiones) · albaranes (/api/albaranes)
  ✅ history (/api/inventory/movimientos)
▸ 8. El estado en Render
  · sahel-erp [web_service] plan=0.5c-512mb url=https://sahel-erp.onrender.com
      suspendido=not_suspended motivo=
  · sahel-db plan=0.1c-256mb estado=available version=16 disco=5GB region=oregon
▸ 9. Se archiva el cliente de prueba (no se borra: archivar no es borrar)
  ✅ El cliente de prueba queda archivado

RESULTADO: 24 correctas, 0 fallidas, 0 avisos
```

---

## 4 · LO QUE QUEDA PENDIENTE

| Pendiente | Por qué |
|---|---|
| **Copia diaria fuera de Render** | La tarea programada **no se puede crear por la API** (Render solo expone `POST /v1/cron-jobs/{id}/runs`), hay que crearla desde el panel con una Blueprint. Además falta decidir el almacén externo (`COPIA_S3_*`) y el aviso (`ALERTA_WEBHOOK`). Sin eso, Render sí hace su copia interna de pago, pero la externa no existe |
| **Datos reales de fábrica** | La base está vacía de datos de empresa. El plan de carga está en `docs/PLAN-INICIALIZACION.md`: primero cajas, envases, recetas y precios, después existencias |
| **Contraseña del administrador** | Está en el gestor de secretos como `ADMIN_PASSWORD` (nunca en el chat ni en el repositorio). Con ella se entra y **la aplicación obliga a cambiarla** |
| **`cleansahel-erp-v2`** | Otro servicio de la misma cuenta (`https://cleansahel.onrender.com`), **sin instancias y sin coste**. Se ha corregido su comando de compilación y no se ha tocado nada más. Se deja como está |
| **Pruebas de liquidaciones** | `comisiones.test.mjs` y `comisiones-ui.test.mjs` se ejecutan contra el servicio público: ahora se pueden lanzar |

---

## 5 · LO QUE NO SE HA HECHO

- **No se ha borrado** nada: ni servicios, ni bases, ni datos, ni repositorios.
- **No se ha cambiado** la URL, ni el servicio, ni el repositorio, ni la rama.
- **No se ha creado** una segunda aplicación: se ha revivido la existente.
- **No se han usado** bases simuladas ni PGlite: **PostgreSQL de servidor**, como
  dicen los logs.
- **No se han impreso** contraseñas, tokens ni secretos: la clave que se quedó
  a la vista se **revocó** y la de la base se **rotó**.
- **No se han cargado** datos de fábrica ni se ha contratado nada fuera del
  techo de 14,52 $/mes.