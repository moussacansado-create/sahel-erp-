# ═══════════════════════════════════════════════════════════════════════════
# RECUPERACIÓN Y OPERACIÓN · SAHEL ERP
# ═══════════════════════════════════════════════════════════════════════════

Este documento explica, paso a paso, cómo se levanta Sahel ERP en producción, cómo
se copia la base de datos, cómo se comprueba que la copia sirve y qué se hace
cuando algo se rompe.

El objetivo es que no dependa de que alguien se acuerde.

---

## 1 · EL PROBLEMA QUE PASÓ, Y POR QUÉ PASÓ

### 1.1 · Lo que se veía

La dirección `https://sahel-erp.onrender.com` contestaba:

```
HTTP/2 503
x-render-routing: suspend

<!DOCTYPE html>
<title>Service Suspended</title>
This service has been suspended.
```

### 1.2 · Lo que lo causó

`render.yaml`, el fichero que describe la infraestructura, declaraba la base de
datos así:

```yaml
databases:
  - name: sahel-db
    plan: free
```

La PostgreSQL **gratis** de Render tiene una fecha de caducidad, y no es una
fecha cualquiera:

| Momento | Qué pasa |
|---|---|
| Día 0 | Se crea la base gratuita |
| **Día 30** | **Caduca.** La base queda inaccesible |
| Día 30–44 | Margen de 14 días para pasarla a un plan de pago |
| **Día 44** | **Render la borra, con todos los datos dentro** |

Una fábrica no puede tener su ERP en un plan que caduca solo. Y una vez
caducada la base, el servicio web que dependía de ella quedó suspendido: no
tenía con qué trabajar.

### 1.3 · El segundo problema, más callado

El mismo fichero pedía la base con `postgresVersion: "15"`. La clave que vale
en Render es `postgresMajorVersion`: **`postgresVersion` no existe**, y una
clave desconocida no da error, simplemente se ignora. Es decir: la base se
creaba con **la versión por defecto de Render**, no con la que el fichero pedía.

Un fichero de infraestructura que parece estar describiendo algo y no lo
describe no es un fichero de infraestructura.

> El `plan: starter` del servicio web, en cambio, **sí** era válido (es un alias
> antiguo del plan de 512 MB). En el `render.yaml` nuevo se usa el
> identificador actual, `0.5c-512mb`, por claridad.

### 1.4 · El tercer problema, el más caro

Al intentar montar una base **nueva** (lo que hace Render al crearla), la
aplicación se caía:

```
new row for relation "permissions" violates check constraint
"permissions_action_check"
```

La causa exacta está en `docs/INFORME-RECUPERACION.md`. En corto: el instalador
sembra los permisos **en medio** de las migraciones, y la migración 078 —la que
amplía la lista de acciones permitidas— todavía no se había aplicado en ese punto.

**Una base nueva no se podía montar.** En la base de producción no se notaba,
porque llevaba la 078 aplicada desde antes.

---

## 2 · DEJARLO EN PIE

Todo lo de esta sección lo hace una persona con acceso al panel de Render. Lo
que hace falta son **dos cosas** y ninguna se puede inventar:

| Qué | Por qué |
|---|---|
| **Una clave de API de Render** | Para poder leer el estado real, los registros y aplicar el cambio sin depender de que alguien haga clic |
| **Una tarjeta en la cuenta** | Los planes de pago no son gratis. Hasta que no haya tarjeta, no hay base de datos que no caduque |

### 2.1 · Lo que se hace primero: LEER el estado real

Con la clave de API:

```bash
export RENDER_API_KEY=rnd_xxxxxxxxxxxx

# El servicio y la base
curl -s -H "Authorization: Bearer $RENDER_API_KEY" \
  https://api.render.com/v1/services | jq '.[] | {name, type, suspendedState, suspendedReason}'
curl -s -H "Authorization: Bearer $RENDER_API_KEY" \
  https://api.render.com/v1/databases | jq '.[] | {name, status, plan, expiredAt, deletedAt}'

# Los registros del servicio, para ver por qué se suspendió
curl -s -H "Authorization: Bearer $RENDER_API_KEY" \
  https://api.render.com/v1/services/srv-xxxx/logs | tail -50
```

`suspendedReason` es lo que dice por qué está suspendido. Los motivos posibles:

- `FREE_INSTANCE_HOURS_EXHAUSTED` — se acabaron las horas gratuitas del mes.
- `SERVICE_INITIATED_TRAFFIC_THRESHOLD` — la salida a internet fue excesiva.
- `PAYMENT_FAILED` / `PAYMENT_REQUIRED` — falta tarjeta o hay una factura sin pagar.
- `MISSING_DEPENDENCY` — falta la base de datos a la que estaba atado.

### 2.2 · Aplicar la infraestructura nueva

#### La vía más corta: el panel de Render, tres clics

No hace falta clave de API ni comandos. Es el camino que documenta Render, y es
el que conserva la dirección:

1. **New → Blueprint** en <https://dashboard.render.com>.
2. **Connect** al repositorio `moussacansado-create/sahel-erp-`, rama `main`.
   El fichero `render.yaml` está en la raíz, así que no hay que indicar la ruta.
3. Revisar la lista que muestra y pulsar **Deploy Blueprint**.

**La URL no cambia, y esto es lo importante.** El blueprint declara el servicio
con el mismo nombre (`sahel-erp`), y Render **adopta el servicio que ya existe**
en lugar de crear otro: le aplica la configuración nueva y conserva su
identidad. La base `sahel-db`, en cambio, ya no existe, así que esa sí se crea
nueva.

> Render avisa de los cambios que va a hacer antes de aplicar nada. **Léelo**:
> si en la lista aparece que crea un servicio web nuevo en vez de actualizar el
> existente, para y avisa: significaría una segunda URL.

#### La vía con clave de API

El fichero `render.yaml` del repositorio describe ya la infraestructura buena.
Con la clave de API:

```bash
curl -s -X POST -H "Authorization: Bearer $RENDER_API_KEY" \
  -H 'Content-Type: application/json' \
  https://api.render.com/v1/blueprints \
  -d '{"repositoryId": "<id-del-repositorio>", "branch": "main"}'
```

Esto **crea** la base `sahel-db` nueva, en plan de pago, y **actualiza** el
servicio web. La URL **no cambia**: el servicio se llama `sahel-erp` y su
dirección sigue siendo `https://sahel-erp.onrender.com`.

> **Antes de aplicar nada**, la base de datos nueva está VACÍA. La antigua ya
> no existe. No se copia ni un dato de ella porque no hay de dónde: está
> borrada en el servidor de Render. Lo que se conserva son las **migraciones**,
> que son el código de la base, y con ellas se reconstruye exactamente el
> mismo esquema (117 tablas, 196 permisos, las mismas vistas y disparadores).
> Los **datos** —clientes, pedidos, cobros, lotes— es lo que hay que volver a
> cargar, y de eso se ocupa el apartado 5.

### 2.3 · Las variables que hay que poner a mano

Dos, y ninguna se puede adivinar:

```
ADMIN_PASSWORD   La contraseña del primer administrador
ADMIN_EMAIL      Su correo (opcional)
ADMIN_NAME       Su nombre (opcional)
```

El `JWT_SECRET` **no** se pone a mano: lo genera Render (`generateValue: true`),
con 256 bits. Si se escribe a mano, se escribe mal.

La aplicación **no crea ninguna cuenta** si no encuentra `ADMIN_PASSWORD`. Es a
propósito: es preferible quedarse cerrado que dejar una credencial conocida.

### 2.4 · Comprobar que ha quedado en pie

```bash
curl -s https://sahel-erp.onrender.com/api/health | jq
# {"ok":true,"service":"cleansahel-erp","base":"ok","time":"..."}

# Entrar con el administrador
curl -s -X POST https://sahel-erp.onrender.com/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"<ADMIN_PASSWORD>"}' | jq '.usuario, .roles'
```

Y la prueba completa, contra PostgreSQL de verdad:

```bash
node server/tests/e2e-postgres-real.mjs
```

---

## 3 · LOS PLANES Y LO QUE CUESTAN

| Qué | Plan | Al mes | Para qué |
|---|---|---|---|
| Servicio web | `0.5c-512mb` | **7,00 $** | La aplicación |
| PostgreSQL | `0.1c-256mb` | **6,00 $** | Los datos |
| Disco de la base (5 GB × 0,30 $/GB) | `diskSizeGB: 5` | **1,50 $** | Los datos, con margen |
| Copia diaria fuera de Render | `0.5c-512mb` | **~0,02 $** | `pg_dump` diario y simulacro semanal |
| Almacén externo de las copias | R2, plan gratuito | **0,00 $** | Donde se mandan las copias |
| | | **≈ 14,52 $** | |

**POR QUÉ LA COPIA DIARIA CUESTA DOS CÉNTIMOS Y NO SIETE DÓLARES.**

Render factura las tareas programadas **por minuto activo**, no por mes:
`0,00016 $/minuto` en el plan de 0,5 CPU. El volcado diario tarda menos de un
minuto, así que el mes cuesta céntimos. La estimación anterior, que contaba la
tarea programada como un mes entero de cómputo, daba 20 $.

Lo que **no** cuesta nada y ya viene dentro de los planes de pago:

- **Exportación lógica diaria** de la base, hecha por Render.
- **Recuperación a un punto en el tiempo** (PITR).
- **Instantáneas** de la base, con 30 días de vida.
- **Bandancha**: 5 GB al mes.

Y lo que se puede apagar si el presupuesto aprieta (los dos céntimos de la
copia diaria): las exportaciones lógicas de Render siguen estando, pero **no
habría copia fuera de Render**. Es exactamente el punto que hay que tener claro: una copia
en el mismo sitio que el original no es una copia, es un espejo.

---

## 4 · LAS COPIAS DE SEGURIDAD

### 4.1 · Tres capas

| Capa | Qué es | Cada cuánto | Dónde está |
|---|---|---|---|
| **1** | Exportación lógica de Render | Diaria | En Render |
| **2** | `pg_dump` de la tarea programada | Diaria | Fuera de Render |
| **3** | Restauración probada | Semanal | Base temporal |

La capa 3 es la que importa. Una copia que nunca se ha restaurado no es una
copia: es una carpeta con confianza.

### 4.2 · Dónde está la copia de la capa 2

Hay que elegir un almacén **que no sea Render**. Todos estos sirven y tienen
plan gratuito:

| Almacén | Plan gratuito | Notas |
|---|---|---|
| **Cloudflare R2** | 10 GB | Sin coste de salida. La opción más recomendada |
| Backblaze B2 | 10 GB | Igual de bueno |
| AWS S3 | 5 GB (12 meses) | Hay que vigilar los cargos |

Se elija el que se elija, se pone en las variables de entorno de la tarea
programada:

```
COPIA_S3_ENDPOINT   https://<cuenta>.r2.cloudflarestorage.com
COPIA_S3_BUCKET     sahel-erp-copias
COPIA_S3_REGION     auto
COPIA_S3_CLAVE      <id de acceso>
COPIA_S3_SECRETO    <clave secreta>
RETENCION_DIAS      30
```

Con eso, la tarea programada de las 03:17 UTC hace:

1. `pg_dump` de la base entera.
2. `pg_restore --list`: **comprueba que el volcado se lee**. Un volcado a medio
   escribir no se manda a ninguna parte.
3. `sha256` de la copia.
4. La manda al almacén.
5. Borra las copias de más de `RETENCION_DIAS` días.

> La cuenta de acceso al almacén **solo** puede escribir y borrar en ese cubo.
> No hace falta ni conviene darle más permisos.

### 4.3 · El simulacro de restauración (la capa 3)

Todos los domingos, la misma tarea programada:

1. Baja la última copia.
2. Crea una base de datos **temporal dentro de la misma instancia**.
3. La restaura entera.
4. Compara el número de filas de **cada una de las 88 tablas**.
5. Borra la base temporal. Siempre.

La base de producción **no se toca**: solo se lee.

Una base normal dentro de la misma instancia de Render no se paga aparte. Por
eso el simulacro es gratis.

Se puede lanzar a mano en cualquier momento:

```bash
bash infra/drill-restauracion.sh          # contra el almacén
COPIA_LOCAL=/ruta/a/copia.dump bash infra/drill-restauracion.sh
```

### 4.4 · Restaurar de verdad

Esto es para el día en que la base de verdad se corrompe o se pierde. **La base
de producción no se toca hasta que hay una copia comprobada**.

```bash
# 1 · Comprobar la copia antes de escribir nada
pg_restore --list /ruta/a/copia.dump | head

# 2 · Restaurar en una base NUEVA (no encima de la que está)
createdb -h <host> -U <usuario> sahel_restaurada
pg_restore -h <host> -U <usuario> -d sahel_restaurada --no-owner --no-acl /ruta/a/copia.dump

# 3 · Mirar si tiene lo que debe
psql -h <host> -U <usuario> -d sahel_restaurada -c "select count(*) from customers"

# 4 · Y SOLO ENTONCES, cambiar la DATABASE_URL del servicio a la base restaurada
```

Para entrar desde fuera hay que abrir la lista de IPs de la base **solo** para
la IP de ese ordenador, y volver a cerrarla después:

```yaml
databases:
  - name: sahel-db
    ipAllowList:
      - source: 203.0.113.4/32     # la IP de quien restores
```

---

## 5 · VOLVER A CARGAR LOS DATOS

La base nueva está vacía. El esquema se reconstruye solo (las migraciones),
pero los **datos** hay que volver a meterlos. De donde salgan, en este orden:

1. **El ERP antiguo**, si sigue funcionando. Es la mejor fuente: tiene los
   clientes, los pedidos, los cobros y los lotes de verdad.
2. **El CSV o el Excel** que se exportara del sistema anterior.
3. **A mano**, lo justo para empezar: cajas, envases, recetas, productos con su
   precio y su stock. Son las cuatro cosas que hacen falta para poder vender.

Lo que se ha perdido, si no hay ninguna de esas fuentes, son los movimientos
concretos: los 26 pedidos, los 12 cobros, los 120 lotes y los 516 movimientos que
había el 18 de octubre de 2026. **El código, el esquema, los permisos y los
módulos siguen enteros**: eso es lo que se conserva.

---

## 6 · VIGILANCIA Y AVISOS

### 6.1 · La salud mira la base

`/api/health` **comprueba que la base contesta**. Si no contesta, contesta
503, y Render reinicia el servicio. Antes contestaba `ok` sin mirar nada: una
base caída pasaba por servicio sano y nadie se enteraba.

| Ruta | Qué dice | Para qué |
|---|---|---|
| `/api/health` | Estado del servicio **y de la base** | Lo que mira Render |
| `/api/health/live` | Solo si el proceso responde | Para distinguir «app caída» de «base caída» |

### 6.2 · El vigilante

`.github/workflows/vigilancia.yml` comprueba la salud cada 10 minutos y, si
falla, deja un aviso en GitHub y avisa por webhook.

Para activarlo, en el repositorio:

```
Settings → Secrets and variables → Actions → New repository secret

ALERTA_WEBHOOK   la URL del webhook (Telegram, Discord o Slack)
```

El webhook de Telegram se hace en un momento: se escribe el token y el chat en
el bot de Telegram y la URL queda así:

```
https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT>
```

Discord y Slack tienen los suyos. Si no hay ninguno, el aviso se queda en el
«issue» de GitHub, que es menos inmediato pero se ve.

### 6.3 · Un segundo vigilante, gratis

UptimeRobot (gratis) o Better Stack (gratis) vigilando
`https://sahel-erp.onrender.com/api/health` con aviso por correo. Son
independientes de GitHub: si GitHub falla, el correo sigue llegando.

---

## 7 · OPERACIÓN DE COTIDIANO

### Desplegar

Un `git push` a `main` despliega. Las migraciones se aplican **antes** de que
arranque la versión nueva (`preDeployCommand`): si una migración falla, el
despliegue se detiene y la versión anterior sigue en pie.

### Probar antes de desplegar

La suite entera, en orden, con el recuento al final y el log de cada prueba:

```bash
bash infra/ejecutar-suite.sh
```

Contra PostgreSQL de verdad —que es lo que se despliega—:

```bash
createdb sahel_prueba_local
DATABASE_URL_PRUEBAS=postgresql://usuario:clave@127.0.0.1:5432/sahel_prueba_local \
  bash infra/ejecutar-suite.sh
```

El nombre de la base tiene que contener «prueba» o «test»: la suite **vacía**
la base que usa, y el arnés se niega a arrancar si el nombre no lo dice.

### Volver atrás

Cada versión desplegada está en el historial de Render y se puede volver a ella:

```bash
curl -s -X POST -H "Authorization: Bearer $RENDER_API_KEY" \
  -H 'Content-Type: application/json' \
  https://api.render.com/v1/services/srv-xxxx/deploys \
  -d '{"clearCache": "do_not_clear", "commitId": "<commit-antiguo>"}'
```

Y en el repositorio hay una etiqueta con el estado bueno de partida:

```bash
git tag -l                      # verlas
git checkout <etiqueta>         # volver al código de entonces
```

### Los registros

```bash
curl -s -H "Authorization: Bearer $RENDER_API_KEY" \
  https://api.render.com/v1/services/srv-xxxx/logs | tail -100
```

---

## 8 · SI ALGO SE ROMPE

| Síntoma | Qué es | Qué hacer |
|---|---|---|
| La página dice *Service Suspended* | El servicio está suspendido | Mirar `suspendedReason` con la clave de API. Casi siempre: falta tarjeta o se acabaron las horas |
| La salud devuelve 503 y `base: no-contesta` | La base no contesta | Mirar los registros de Render. El servicio se reinicia solo; si no vuelve, es que la base está mal |
| *cannot reach database server* en los registros | La base cambió de sitio o se reinició | Revisar `DATABASE_URL` en el panel |
| No se puede entrar | Contraseña o bloqueos | Cinco intentos fallidos bloquean la cuenta 15 minutos. `MAX_FAILED_ATTEMPTS` y `LOCK_MINUTES` se cambian en el panel |
| El login funciona pero las pantallas están vacías | Permisos | Un usuario sin roles no ve nada. Comprobar con `GET /api/auth/me` |
| *checksum* de migración | Se editó una migración ya aplicada | Las migraciones son inmutables. Crear una nueva |
| Una copia no se puede restaurar | El simulacro falla | **Esto es exactamente para lo que está el simulacro.** Hay que arreglarlo antes de que pase nada grave |

### La cuenta del administrador se bloqueó

Síntoma: el login contesta **423 · Cuenta bloqueada. Inténtalo de nuevo en 15
minuto(s)**. No es un fallo del servidor: el ERP bloquea la cuenta tras
`MAX_FAILED_ATTEMPTS` (5) intentos fallidos, en las columnas `failed_attempts`
y `locked_until` de `users`.

Hay dos salidas:

- **Esperar** los 15 minutos. El bloqueo caduca solo, y en el siguiente login
  correcto el contador vuelve a cero.
- **Restablecer la contraseña**, que además pone el contador a cero y anula el
  bloqueo. Es lo que hay que hacer cuando la contraseña no se recuerda.

Para restablecerla hay que escribir en la base, y desde fuera no se puede:
`ipAllowList: []` deja la base solo dentro de Render y el host externo no
existe. La vía que funciona es un **job one-off del propio servicio**, que sí
corre dentro de la red de Render:

```bash
# 1 · Calcular el hash con el módulo real del ERP (argon2id con los mismos
#     parámetros que usa la aplicación: así el hash es indistinguible)
cd /workspace/sahel-erp
HASH="$(CLAVE_ADMIN='la-nueva-contraseña' node --input-type=module -e \
  "import {hashPassword} from './server/src/security/passwords.js'; \
   process.stdout.write(await hashPassword(process.env.CLAVE_ADMIN))")"

# 2 · Script que anula el bloqueo y pone el hash nuevo
cat > /tmp/reset-admin.mjs <<'JS'
import pg from 'pg'
const HASH = 'PEGAR_AQUI_EL_HASH'
const cliente = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
})
await cliente.connect()
await cliente.query(
  `UPDATE users
      SET password_hash = $1, failed_attempts = 0, locked_until = NULL,
          must_change_password = TRUE, password_changed_at = now()
    WHERE lower(username) = lower('admin')`, [HASH])
await cliente.end()
JS

# 3 · Lanzarlo como job one-off. El base64 evita peleas con las comillas:
#     el hash lleva `$` y el SQL lleva comillas simples
B64=$(base64 -w0 /tmp/reset-admin.mjs)
/workspace/.tools/render jobs create srv-db80bptg1s2s738i2u00 \
  --start-command "echo $B64 | base64 -d | node --input-type=module" --confirm

# 4 · Comprobar que entra (24 comprobaciones, incluida la persistencia)
export ADMIN_PASSWORD='la-nueva-contraseña'
bash infra/verificar-produccion.sh
```

Para que esto no vuelva a dejar a nadie fuera de su propio sistema, la misma
contraseña queda como variable **`ADMIN_PASSWORD` del servicio**: en el panel de
Render (`sahel-erp` → Environment) está siempre a mano, y es lo que se usa en
las comprobaciones automáticas.

> La web todavía no tiene pantalla de «cambiar contraseña» — la API sí la tiene
> (`POST /api/auth/cambiar-contrasena`, con la contraseña actual y la nueva).
> Es el siguiente hueco de la interfaz, si se quiere cerrar.

---

## 9 · LO QUE NO HAY QUE HACER

- **No borrar la base** para «empezar de cero». Se recupera con una copia, o no
  se recupera.
- **No editar una migración ya aplicada**. El migrador comprueba el checksum y
  se niega a arrancar. Se crea una migración nueva.
- **No dejar la base en el plan gratuito**. Caduca a los 30 días y a los 44 la
  borran.
- **No poner el `JWT_SECRET` en el repositorio**. El repositorio es público.
- **No dejar la `DATABASE_URL` escrita a mano**. En el fichero de infraestructura
  se declara con `fromDatabase` y Render la mantiene al día sola.
- **No abrir la base a internet sin motivo.** `ipAllowList: []` significa
  «solo desde dentro de Render».
