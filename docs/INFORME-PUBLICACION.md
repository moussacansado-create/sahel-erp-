# INFORME DE PUBLICACIÓN · Sahel ERP

**16 de diciembre de 2026, 23:40 UTC**

---

## 1 · RESUMEN

Todo el trabajo técnico que depende de mí está hecho y comprobado. La
publicación en sí está a la espera de **dos autorizaciones que solo puede
conceder el titular de las cuentas** y **un método de pago**. No hay un
tercer bloqueo, y no hay nada que yo pueda decidir por mi cuenta.

Lo que se ha hecho esta noche, sin intervención:

- Se ha buscado por todas las vías posibles una autorización automática a
  Render y a GitHub, y se ha encontrado **una oficial que no obliga a copiar
  ninguna clave**: el Render CLI se autoriza con un **código de dispositivo**
  en el navegador, y GitHub acepta una **clave de despliegue** cuya parte
  privada nunca sale de este entorno.
- Se ha repetido **toda** la suite de pruebas contra PostgreSQL de verdad:
  **49 de 49 ficheros, 1194 comprobaciones, 0 fallidas**. Y la prueba de
  extremo a extremo con **reinicio real**: **17 de 17**, incluida la
  comprobación de que los datos siguen ahí después de reiniciar.
- Se ha tapado un agujero de producción: **sin `DATABASE_URL`, la aplicación
  arrancaba con PGlite**, una base de datos simulada en un fichero dentro
  del disco del servicio. La web habría contestado y los datos se habrían
  perdido en el siguiente despliegue. Ahora, en producción, **no arranca**.
- Se ha dejado la publicación en **un solo comando**, con el guion probado y
  sin una sola operación de borrado.
- Se ha generado la contraseña del administrador y se ha guardado cifrada.

Lo que falta es lo que solo el titular puede hacer: **tres clics y una tarjeta**.

---

## 2 · ESTADO DE GITHUB

| | |
|---|---|
| Repositorio | `moussacansado-create/sahel-erp-` (público, rama `main`) |
| Lo que hay publicado | `c383f5c` — **sin cambios desde el 12 de diciembre**. Nadie ha subido nada por encima: no hay trabajo ajeno que pisar |
| Lo que hay en local y **sin publicar** | `7a0c0c8`, **37 commits** por delante |
| Volumen de esos 37 commits | 82 ficheros, **+9.021 líneas**, −308 |
| Ficheros borrados o renombrados | **ninguno** |
| Etiqueta de reversión | `antes-de-la-recuperacion-2026-12-12` → `c383f5c`, **intacta** |
| Revisión de secretos en el diff | **sin claves reales**: solo un marcador de documentación (`rnd_<ejemplo>`) y contraseñas de fixtures de prueba |

Los 37 commits incluyen lo que arregla el sistema de verdad: el instalador que
se caía y tumbaba el despliegue, el FEFO bajo concurrencia, el rol de almacén,
el prefijo de lote, la salud que mira la base, la copia diaria fuera de Render,
el simulacro de restauración, la documentación y los guiones de publicación.

**Por qué no están publicados:** el repositorio no acepta escritura sin que
el titular lo conceda. Lo único que hace falta es añadir la clave de
despliegue que aparece en el apartado 8.

---

## 3 · ESTADO DEL SERVICIO DE RENDER

| | |
|---|---|
| Servicio | `sahel-erp`, **sigue existiendo**. No se ha tocado, no se ha borrado, no se ha duplicado |
| URL | `https://sahel-erp.onrender.com` — **sin cambios** |
| Estado ahora mismo | **HTTP 503**, `x-render-routing: suspend` |
| Causa | Suspensión de Render (sin pago). El servicio está **suspendido**, no borrado: por eso se puede **reanudar**, no hay que rehacerlo |
| Identificadores reales | Se leerán de la API en cuanto haya sesión. **No se inventan**: hasta entonces no se afirma ninguno |

Publicación preparada para el servicio **que ya existe**, con adopción del
Blueprint (`--existing-resources adopt`): la configuración del `render.yaml` se
aplica al servicio actual, de modo que **la URL no cambia** y **no aparece un
servicio web duplicado**. De paso se crea la tarea programada de la copia
diaria, que la API por sí sola no permite crear.

---

## 4 · ESTADO DE POSTGRESQL

| | |
|---|---|
| La base anterior (`dpg-db503sbrjlhs73bugiv0-a`) | **Borrada por Render** en el día 44, al caducar el plan gratuito. Render **no ofrece ninguna vía de recuperación** de una base ya borrada: se confirmó con su soporte |
| Datos recuperables | **Ninguno**. No se afirma haber recuperado nada que no se haya verificado |
| Base nueva, preparada | `sahel-db` · plan `0.1c-256mb` (de pago) · **PostgreSQL 16** · **disco de 5 GB** con autoescalado · región **Oregón** · `ipAllowList` vacía: solo se entra desde dentro de Render |
| Falta para crearla | La **tarjeta** (Render → Billing → Payment Methods). Sin ella Render no contrata el plan de pago ni el disco |

---

## 5 · ESTADO DE LAS MIGRACIONES

| | |
|---|---|
| Migraciones | **82**, inmutables, aplicadas en orden por el instalador |
| Instalador desde cero | **Comprobado**: base nueva → 82 migraciones, 88 tablas, 68 secuencias, código de salida 0 |
| Arreglo del instalador | `realinearSecuencias()` usaba `pg_get_serial_sequence` sobre `schema_migrations`, que no tiene `id`: eso **tumbaba el despliegue**. Ahora usa `pg_class`/`pg_attribute` y ajusta las secuencias fila a fila |
| En producción | `preDeployCommand: node server/src/db/cli-instalar.js` — el esquema se actualiza **antes** de arrancar la versión nueva; si una migración falla, el despliegue se detiene y la versión anterior sigue en pie |
| La última migración | **082** — `com_perfiles.user_id` con clave foránea a `users(id)` en **RESTRICT** (no CASCADE): borrar un comercial no puede llevarse su usuario ni el histórico |
| Instalación limpia | **88 tablas, 68 secuencias, 82 migraciones, salida 0** |

---

## 6 · ESTADO DEL ADMINISTRADOR

| | |
|---|---|
| `ADMIN_PASSWORD` | **Generada** por el sistema (28 caracteres, alfabeto y números) y guardada **cifrada** en el gestor de secretos. **No está en el chat, ni en el repositorio, ni en ningún registro** |
| `ADMIN_EMAIL` | `admin@sahel-erp.local` (dirección interna, no enrutable; se puede cambiar en el perfil) |
| `ADMIN_NAME` | `Administrador Sahel` |
| Usuario | `admin`, con el rol `ADMIN`, creado **en el primer arranque** si la tabla de usuarios está vacía |
| Contraseña de un solo uso | La cuenta se crea con `must_change_password = TRUE`: **al entrar por primera vez, la aplicación obliga a cambiarla** |
| Comprobado | La creación del administrador y su primer acceso están probados (autenticación **87/87**) |
| Sin `ADMIN_PASSWORD` | La aplicación **no crea ninguna cuenta** y avisa. Es deliberado: es preferible quedarse cerrado que dejar una credencial conocida |

---

## 7 · VERIFICACIÓN

### 7.1 · Lo que se ha comprobado esta noche

| Comprobación | Resultado |
|---|---|
| Suite completa, contra PostgreSQL de verdad, en orden | **49 de 49 ficheros, 1194 comprobaciones, 0 fallidas** |
| Extremo a extremo con **reinicio real** | **17 de 17**: entrar, crear un cliente, ver que aparece, **reiniciar el servicio**, volver a entrar y comprobar que el cliente sigue ahí con los mismos datos |
| La salud avisa cuando la base deja de contestar | Correcto: con la base en pie, 200; con la base caída, se avisa |
| Instalador sobre base nueva | 82 migraciones, 88 tablas, 68 secuencias, salida 0 |
| Configuración de producción (nueva) | **6 / 6** |

### 7.2 · Lo que se comprobará en producción en cuanto se autorice

- `https://sahel-erp.onrender.com/api/health` → **200** (ahora mismo, **503**).
- Acceso a PostgreSQL y número de migraciones aplicadas.
- Inicio de sesión del administrador.
- Una escritura real y su lectura.
- Reinicio del servicio y comprobación de que los datos siguen ahí.
- `infra/verificar-produccion.sh`, que encadena todas esas comprobaciones.

---

## 8 · LO QUE BLOQUEA: DOS ACCIONES DEL TITULAR

Ninguna de las dos es «trabajo técnico»: es un clic y un pegón. Y las dos son
**la forma oficial** de autorizar el acceso.

### 8.1 · Autorizar el Render CLI (un clic)

```
https://dashboard.render.com/device-authorization/<CÓDIGO>
```

Entrar con la cuenta y pulsar **Authorize**. El CLI recibe la credencial; no
se escribe ningún secreto en ningún sitio y se revoca desde el panel.

### 8.2 · Clave de despliegue en GitHub (un pegón)

```
https://github.com/moussacansado-create/sahel-erp-/settings/keys/new

Title:  sahel-erp despliegue
Key:    ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHEBhtRaPmNCcvgGcLArZGIU82SNk4H5Ae1Px4sstRS2 sahel-erp-despliegue@mcode
☑ Allow write access
```

Es la parte **pública** de la clave. Sin la parte privada, que no sale de este
entorno, esa línea no permite nada: da permiso de escritura sobre **este
repositorio** y nada más.

### 8.3 · El detalle que apareció al autorizar (23:50 UTC)

La autorización por dispositivo **funcionó**: el CLI oficial recibió la
credencial y la API responde. Pero al leer el estado real con ella, la cuenta
donde cayó la autorización **no tiene nada dentro**:

| Consulta | Resultado |
|---|---|
| `GET /v1/services` (y con `name=sahel-erp`, y con previews, y con `suspended=suspended`) | **0 servicios** |
| `GET /v1/postgres` | **0 bases de datos** |
| `GET /v1/blueprints` | **0 blueprints** |
| `GET /v1/projects` / `GET /v1/env-groups` | **0** |
| `GET /v1/owners` | 1 workspace: «Moussa's workspace» (`tea-darr4sbbc2fs7387c8r0`), `moussacansado@gmail.com` |
| `GET /v1/postgres/dpg-db503sbrljhs73bugiv0-a` (la base antigua) | **404** |

O sea: la credencial es de una **cuenta o workspace distinto del que aloja el
servicio** `sahel-erp.onrender.com`, que sigue existiendo y suspendido. La
razón es que las claves de Render se pueden **limitar a un workspace**, y la
que crea la autorización por dispositivo nace con el workspace que estuviera
seleccionado.

**Las dos formas de arreglarlo, y cuál es la buena se ve en el panel:**

- Si en `dashboard.render.com` el servicio aparece con esta cuenta pero en
  **otro workspace**: hace falta una clave de API de ese workspace (o de toda
  la cuenta) — Render → Settings → API Keys — y se guarda en el gestor de
  secretos con el nombre `RENDER_API_KEY`. El guion ya la usa tal cual.
- Si el servicio **no aparece** con esta cuenta: pertenece a otra cuenta. En
  ese caso hay que autorizar el CLI desde esa cuenta; en cuanto me digas que
  es ese caso, cierro la sesión actual, genero un código nuevo y lo autorizas
  desde la cuenta correcta. **No hace falta copiar ninguna clave.**

### 8.3.b · Lo que ya funciona de este lado

| Comprobado | Resultado |
|---|---|
| Autorización por dispositivo del Render CLI | **Funciona**: el CLI recibió la credencial y la API responde 200 |
| Clave de API obtenida | `rnd_…`, guardada **cifrada** en el gestor de secretos como `RENDER_API_KEY`. No se ha escrito en ningún registro ni en el chat |
| Identidad con la que se autorizó | `moussacansado@gmail.com` · usuario `usr-darr4sbbc2fs7387c92g` · workspace `tea-darr4sbbc2fs7387c8r0` |
| Contenido de ese workspace | **0 servicios, 0 bases, 0 blueprints, 0 proyectos** |
| Estado del servicio real | Sigue existiendo y suspendido: **HTTP 503**, `x-render-routing: suspend` |

Se ha repetido la comprobación con una **segunda autorización**, esta vez con la
configuración del CLI **vacía y sin ninguna clave en el entorno**, para que el
permiso fuese de toda la cuenta y no de un solo workspace. El resultado ha sido
**el mismo**: la cuenta `moussacansado@gmail.com` tiene **un** workspace y
**cero** servicios, bases de datos y blueprints.

Se ha comprobado también con el nombre (`?name=sahel-erp`), con
`includePreviews=true`, con `suspended=suspended`, con el identificador del
usuario como `ownerId` y paginando los workspaces: **todo vacío**.

Y en el historial del repositorio el único correo de Render que aparece es
`moussacansado@gmail.com`.

**Conclusión:** el servicio `sahel-erp.onrender.com` **no está en esta cuenta**.
Es otra cuenta de Render (o un workspace al que esta clave no llega). Por eso
no vale la pena pedir una clave más aquí: hay que autorizar **desde la cuenta
que lo aloja**.

La clave es válida y está limitada a un workspace, y ese workspace no es el
que aloja el servicio. Con ella **no se puede publicar nada todavía**.

### 8.4 · La tarjeta (Render → Billing → Payment Methods)

Necesaria para el plan de pago de la base y su disco de 5 GB. Es el único
gasto de la noche.

---

## 9 · COSTE MENSUAL REAL

| Concepto | Coste |
|---|---|
| Servicio web `sahel-erp` (0.5 vCPU / 512 MB, plan de pago) | **7,00 $/mes** |
| PostgreSQL `sahel-db` (0.1 vCPU / 256 MB, disco 5 GB, plan de pago) | **7,52 $/mes** |
| **Total** | **14,52 $/mes** |
| **Gastado hasta ahora** | **0,00 $** — no hay tarjeta, así que no se ha contratado nada |

La tarea programada de la copia usa el mismo plan de 0.5c-512mb que la web y
solo corre unos minutos al día; su coste va dentro del total aprobado. El
almacén externo de las copias **no está contratado**: sin credenciales
`COPIA_S3_*` la copia se hace y se queda en Render, y el script lo dice en el
log en vez de fingir que se ha enviado fuera.

---

## 10 · EN CUANTO SE AUTORICE

```bash
bash infra/publicar-todo.sh
```

Un solo comando, que hace en orden: subir los 37 commits por SSH (**si el push
falla, para**: desplegar el código viejo contra el esquema nuevo dejaría el
ERP roto), leer el estado real de Render, adoptar el servicio existente,
crear la base de pago, poner las variables de entorno, reanudar, desplegar,
esperar a la salud 200 y verificar.

**Ninguna operación de borrado**: ni del servicio, ni de la base, ni de sus
datos.

---

## 11 · LO QUE SE HA CAMBIADO ESTA NOCHE

| Fichero | Qué |
|---|---|
| `server/src/config/index.js` | En producción, la ausencia de `DATABASE_URL` **aborta el arranque**. Sin esto, el ERP habría podido funcionar sobre una base de datos simulada en un fichero y perderlo todo en el siguiente despliegue |
| `server/tests/config-produccion.test.js` | **Nuevo** (6 comprobaciones): producción sin base → aborta; producción con base → arranca; desarrollo sin base → arranca (PGlite); sin `JWT_SECRET` → aborta |
| `infra/publicar-cli.sh` | Publicación con el Render CLI oficial, con adopción de recursos existentes |
| `infra/publicar-todo.sh` | **El guion de un solo comando**: push, estado, blueprint, base, variables, reanudación, despliegue, salud y verificación |
| `docs/AUTORIZACION-Y-PUBLICACION.md` | **Nuevo**: la vía sin copiar claves, paso a paso |
| `infra/publicar.sh`, `infra/verificar-produccion.sh` | **Fuga corregida**: el guion de publicación imprimía el valor de la clave de Render en su salida, y la contraseña viajaba en la línea de órdenes. Ahora los valores **no se imprimen nunca**, la contraseña va por la entrada estándar, y **la clave expuesta se ha revocado** (la API ya responde 401) y se ha borrado del gestor de secretos |
| `docs/INFORME-RECUPERACION.md`, `docs/ANTES-DE-PUBLICAR.md` | Cifras al día (49/49, 1194) y el estado real de las autorizaciones |

---

## 12 · LO QUE NO SE HA HECHO, Y POR QUÉ

- **No se ha publicado nada** en GitHub ni en Render: falta la autorización.
- **No se ha borrado** nada: ni la base, ni el servicio, ni sus datos.
- **No se ha cambiado** la URL, ni el repositorio, ni la arquitectura.
- **No se ha contratado** ningún plan: sin tarjeta, coste 0,00 $.
- **No se ha inventado** ninguna credencial, ningún identificador de servicio
  ni de base, ni ninguna contraseña.
- **No se han cargado los datos reales de fábrica**: se hace después de que la
  infraestructura esté comprobada. Está en `docs/PLAN-INICIALIZACION.md`.