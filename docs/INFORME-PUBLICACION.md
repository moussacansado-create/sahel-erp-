# INFORME DE PUBLICACIÓN · Sahel ERP

**17 de diciembre de 2026, 00:40 UTC**

---

## 1 · RESUMEN

Esta noche se ha-ddado el paso que faltaba: **la autorización oficial de Render**
(por dispositivo, sin copiar ninguna clave) y, con ella, el **estado real** de
la cuenta. El servicio que hay que revive se ha encontrado y se ha dejado
**preparado y corregido**; lo único que impide que arranque es un **método de
pago**.

| | |
|---|---|
| **GitHub** | ✅ **42 commits publicados** en `main` (de `c383f5c` a `427fc95`), verificados por la API de GitHub y por `git fetch`. Pendientes: **0** |
| **Render** | ⚠️ Servicio `sahel-erp` **encontrado**, **configurado y con las variables puestas**. Sigue **suspendido por facturación** |
| **PostgreSQL** | ⚠️ La base anterior **no existe** (la borró Render). La nueva **no se puede crear** hasta que haya tarjeta: Render contesta **402 `billing_suspended`** |
| **Verificación** | ✅ 49/49 ficheros de prueba, **1194 comprobaciones, 0 fallidas**; extremo a extremo con reinicio real **17/17** |
| **Coste** | 14,52 $/mes de techo. **Gastado: 0,00 $** |

---

## 2 · ESTADO DE GITHUB

| | |
|---|---|
| Repositorio | `moussacansado-create/sahel-erp-` (público, rama `main`) |
| Publicado | `c383f5c` → **`427fc95`**: 42 commits, 82 ficheros, +9.021 líneas, −308 |
| Acceso | **Clave de despliegue SSH** (parte pública en el repositorio; la privada nunca sale de este entorno). Cero tokens usados |
| Ficheros borrados o renombrados | **ninguno** |
| Etiqueta de reversión | `antes-de-la-recuperacion-2026-12-12` → `c383f5c`, **intacta** |
| Secretos en el diff | **ninguno**: solo un marcador de documentación y contraseñas de fixtures |

---

## 3 · ESTADO DEL SERVICIO DE RENDER

La cuenta autorizada es **`mndiayediawara@gmail.com`**, workspace
**«My Workspace»** (`tea-d9rk482jobas73dl4pgg`). Contiene **dos** servicios:

| Servicio | ID | URL | Estado |
|---|---|---|---|
| **`sahel-erp`** ← el objetivo | `srv-db80bptg1s2s738i2u00` | **`https://sahel-erp.onrender.com`** | `suspended` · motivos: **`billing`**, `stuck_crashlooping` |
| `cleansahel-erp-v2` | `srv-d9rkbu740ujc73bmvt8g` | `https://cleansahel.onrender.com` | `suspended` · motivo: `billing` |

El objetivo **coincide con lo pedido**: mismo repositorio, misma rama `main`,
**URL conservada**, plan `0.5c-512mb`, región `oregon`.

### 3.1 · Lo que estaba roto y se ha corregido

| Problema | Cómo estaba | Ahora |
|---|---|---|
| **El comando de compilación** | Descargaba un `.tar.gz` de una URL con **firma caducada** (`x-oss-expires=3600`, del 27-10-2026): cuatro despliegues seguidos en **`build_failed`** | `npm install --omit=dev` |
| **Migraciones** | No se ejecutaban antes de arrancar la versión nueva | `preDeployCommand: node server/src/db/cli-instalar.js` |
| **La salud** | Sin comprobación: Render no reiniciaba nunca | `healthCheckPath: /api/health` |
| **El cierre** | 30 s por defecto y SIGKILL con la base abierta | `maxShutdownDelaySeconds: 120` |
| **Variables de entorno** | `ADMIN_PASSWORD` de **8 caracteres** y `JWT_SECRET` heredado | 7 variables: `NODE_ENV`, `DATABASE_SSL`, `CORS_ORIGINS`, `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` y `JWT_SECRET` **nuevos y generados** |
| **`DATABASE_URL`** | Apuntaba a `dpg-db503sbrljhs73bugiv0-a`, **la base que Render borró** | **Quitada** (apuntar a una instancia muerta solo daba errores de conexión). Se vuelve a poner en cuanto exista la base nueva |

---

## 4 · ESTADO DE POSTGRESQL

| | |
|---|---|
| La base anterior | Instancia `dpg-db503sbrljhs73bugiv0-a`, base de datos `sahel_8eil` — borrada por Render al caducar el plan gratuito. **La cuenta no tiene ninguna instancia PostgreSQL** |
| ¿Recuperable? | **No.** Render no conserva copia, snapshot ni exportación de una instancia eliminada, y su soporte lo confirmó. **No se afirma haber recuperado nada** |
| Base nueva, preparada | `sahel-db` · `0.1c-256mb` (de pago) · **PostgreSQL 16** · **disco de 5 GB** con autoescalado · **Oregón** · `ipAllowList` vacía |
| Por qué no está creada | Render contesta **402 `billing_suspended`** a cualquier recurso de pago. Hace falta un método de pago en la cuenta |

---

## 5 · ESTADO DE LAS MIGRACIONES

| | |
|---|---|
| Migraciones | **82**, inmutables y en orden |
| Instalador desde cero | **Comprobado**: base nueva → 82 migraciones, 88 tablas, 68 secuencias, salida 0 |
| Arreglo del instalador | `realinearSecuencias()` usaba `pg_get_serial_sequence` sobre `schema_migrations`, que no tiene `id`: eso **tumbaba el despliegue**. Ahora usa `pg_class`/`pg_attribute` y ajusta las secuencias fila a fila |
| En producción | Se aplican en el `preDeployCommand`, **antes** de arrancar la versión nueva: si una migración falla, el despliegue se detiene y la versión anterior sigue en pie |

---

## 6 · ESTADO DEL ADMINISTRADOR

| | |
|---|---|
| `ADMIN_PASSWORD` | **Generada** (28 caracteres) y guardada **cifrada** en el gestor de secretos. La anterior, de 8 caracteres, está **sustituida** |
| `JWT_SECRET` | **Generada** (64 caracteres hexadecimales) y guardada cifrada. Sustituye a la heredada |
| `ADMIN_EMAIL` / `ADMIN_NAME` | `admin@sahel-erp.local` / `Administrador Sahel` |
| Usuario | `admin`, con rol `ADMIN`, creado en el primer arranque; la contraseña es de un solo uso y la aplicación **obliga a cambiarla** al entrar |
| En el gestor de secretos | `ADMIN_PASSWORD` y `JWT_SECRET`. **Ninguno está en el chat, ni en el repositorio, ni en los registros** |

---

## 7 · VERIFICACIÓN

### 7.1 · Comprobado

| Comprobación | Resultado |
|---|---|
| Suite completa contra PostgreSQL de verdad, en orden | **49 de 49 ficheros, 1194 comprobaciones, 0 fallidas** |
| Extremo a extremo con **reinicio real** | **17/17**: entrar, crear un cliente, ver que aparece, **reiniciar el servicio**, volver a entrar y comprobar que sigue ahí con los mismos datos |
| Configuración de producción | **6/6** (en producción no se arranca con una base simulada) |
| Instalador sobre base nueva | 82 migraciones, 88 tablas, 68 secuencias, salida 0 |
| Publicación en un comando | `infra/publicar-todo.sh`, probado contra la API real (lee los dos servicios, detecta el `402` de facturación y lo dice) |

### 7.2 · Pendiente de comprobar en producción

- `https://sahel-erp.onrender.com/api/health` → **200** (ahora mismo, **503**).
- Acceso a PostgreSQL y migraciones aplicadas.
- Inicio de sesión del administrador.
- Una escritura real y su lectura.
- Reinicio del servicio y persistencia de los datos.

---

## 8 · LO QUE FALTA: UN SOLO PASO

**Un método de pago en la cuenta de Render `mndiayediawara@gmail.com`.**

Render → Billing → Payment Methods → añadir tarjeta. Es todo lo que separa
ahora mismo el ERP de estar en marcha, y no es un paso técnico: es un clic.

Los tres errores que devuelve Render sin tarjeta, textuales:

| Operación | Respuesta de Render |
|---|---|
| Crear la base de pago | `402 billing_suspended` |
| Reanudar el servicio | `400 only services suspended by a user can be resumed` (la suspensión la puso Render, no el usuario) |
| Desplegar | `400 cannot deploy suspended service` |

En cuanto haya tarjeta, `bash infra/publicar-todo.sh` hace el resto sin más
intervención: crea `sahel-db` con su disco, pone `DATABASE_URL`, reanuda,
despliega, espera al 200 y ejecuta las nueve comprobaciones.

---

## 9 · COSTE MENSUAL REAL

| Concepto | Coste |
|---|---|
| Servicio web `sahel-erp` (0.5c-512mb, plan de pago) | **7,00 $/mes** |
| PostgreSQL `sahel-db` (0.1c-256mb, disco 5 GB, plan de pago) | **7,52 $/mes** |
| **Total** | **14,52 $/mes** |
| **Gastado hasta ahora** | **0,00 $** — sin método de pago no hay cobro |

---

## 10 · LO QUE SE HA CAMBIADO ESTA NOCHE

| Dónde | Qué |
|---|---|
| GitHub | 42 commits publicados |
| Servicio `sahel-erp` | Compilación, migraciones previas, salud, cierre y 7 variables de entorno |
| `server/src/config/index.js` | En producción, sin `DATABASE_URL` **no se arranca** (antes podía usar PGlite, una base simulada en un fichero) |
| `server/tests/config-produccion.test.js` | **Nuevo** (6 comprobaciones) |
| `infra/publicar-todo.sh`, `infra/render-lee.py` | Publicación de un solo comando, con un lector de JSON aparte para no pelearse con las comillas |
| `infra/publicar.sh`, `infra/verificar-produccion.sh` | **Fuga corregida**: los guiones ya **no imprimen credenciales** y la contraseña no viaja por la línea de órdenes |
| `docs/INFORME-RECUPERACION.md`, `docs/ANTES-DE-PUBLICAR.md`, `docs/AUTORIZACION-Y-PUBLICACION.md` | Cifras al día y el estado real de las autorizaciones |

---

## 11 · LO QUE NO SE HA HECHO, Y POR QUÉ

- **No se ha publicado nada en Render**: el servicio está suspendido por
  facturación y Render no permite desplegar ni crear recursos de pago hasta
  que haya un método de pago.
- **No se ha borrado** nada: ni el servicio, ni la base, ni sus datos.
- **No se ha cambiado** la URL, ni el repositorio, ni la rama, ni el plan.
- **No se ha recreado** la base anterior: no es recuperable y se crea una
  nueva, con disco, en el mismo plan que el aprobado.
- **No se han cargado los datos reales de fábrica**: se hace después de que
  la infraestructura esté comprobada (`docs/PLAN-INICIALIZACION.md`).
- **No se ha inventado** ninguna credencial ni ningún identificador: todos los
  IDs de este informe salen de la API de Render.