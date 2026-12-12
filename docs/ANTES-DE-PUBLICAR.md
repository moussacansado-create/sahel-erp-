# ANTES DE PUBLICAR · Sahel ERP

> Lo que hay que decidir, lo que hay que autorizar y lo que queda por hacer.
> Nada de esto se ha aplicado en tu cuenta de Render ni en tu repositorio:
> hasta que lo autorices, no se publica nada.
>
> Fecha de esta revisión: **12 de diciembre de 2026**.
> Precios de Render verificados hoy en <https://render.com/pricing>.

---

## 1 · EL COSTE DEFINITIVO

### 1.1 · Lo que cuesta la infraestructura, mes a mes

| Qué | Plan | Precio |
|---|---|---:|
| Servicio web `sahel-erp` (0,5 CPU / 512 MB) | `0.5c-512mb` | **7,00 $** |
| Base de datos `sahel-db` (0,1 CPU / 256 MB) | `0.1c-256mb` | **6,00 $** |
| Disco de la base (5 GB × 0,30 $/GB) | `diskSizeGB: 5` | **1,50 $** |
| Copia diaria fuera de Render (cron 0,5 CPU / 512 MB) | `0.5c-512mb` | **~0,02 $** |
| Almacén externo de las copias (Cloudflare R2, 10 GB) | plan gratuito | **0,00 $** |
| Avisos por webhook (Telegram, Discord o Slack) | — | **0,00 $** |
| Dominio `sahel-erp.onrender.com` | — | **0,00 $** |
| **TOTAL** | | **≈ 14,52 $/mes** |

Ronda: **unos 15 $ al mes** (14,52 $, que con los impuestos de la cuenta pueden
quedar en 15–17 $).

### 1.2 · Por qué el cron sale tan barato

Render factura las tareas programadas **por minuto activo**, no por mes:
`0,00016 $/minuto` en el plan de 0,5 CPU. La copia diaria tarda menos de un
minuto, así que el mes cuesta céntimos.

La estimación anterior de **20 $/mes** era más conservadora porque contaba el
cron como un mes entero de cómputo. La cifra real, con los precios de hoy, es
la de la tabla.

### 1.3 · Las alternativas, con su precio

| Opción | Precio | Qué se pierde |
|---|---:|---|
| **La de arriba** (web + BD + disco + copia externa) | **≈ 14,52 $/mes** | Nada |
| Sin la copia externa (sin la tarea programada) | ≈ 14,50 $/mes | La copia diaria vive solo dentro de Render |
| Base de datos con 1 GB de RAM (`0.5c-1g`) | ≈ 21,50 $/mes | Nada; más margen si la fábrica crece |
| Servicio web con 1 CPU y 2 GB (`1c-2g`) | ≈ 32,50 $/mes | Nada; para muchos usuarios simultáneos |
| Todo en plan **gratuito** | 0 $/mes | **La base caduca a los 30 días y Render la borra el día 44. Es exactamente lo que pasó.** |

### 1.4 · Lo que no cuesta dinero pero hay que decidir

| Qué | Por qué importa |
|---|---|
| **Método de pago en la cuenta de Render** | Sin él, Render no deja contratar planes de pago ni mantener vivos los que ya existen |
| **Almacén externo de copias** (R2, Backblaze B2 o S3) | Es la única copia que sobrevive a que Render deje de existir o a que se cierre la cuenta. Con el plan gratuito de R2 (10 GB) no se paga nada |
| **`ADMIN_PASSWORD`** | La contraseña del primer administrador. Sin ella, la aplicación no crea ninguna cuenta: se queda cerrado. Va en el panel de Render, nunca por el chat ni en el repositorio |

---

## 2 · LO QUE ESTÁ HECHO Y VERIFICADO

Las ocho tareas del encargo, una por una:

| # | Tarea | Estado | Cómo se ha comprobado |
|---|---|---|---|
| 1 | Vía de recuperación de la base con soporte de Render | **Hecha** | Documentada en `docs/RENDER-SOPORTE-Y-COPIAS.md`, con el texto oficial de Render y el enlace a cada fuente. **Respuesta: no hay vía.** Render no conserva copias de una base eliminada, y la base gratuita no tuvo ni PITR ni exportación lógica |
| 2 | Defecto real de concurrencia FEFO | **Corregido** | Bloquear primero y repartir después, con la cantidad real del lote. Prueba de regresión nueva: `server/tests/concurrencia-fefo.test.js`. **19/19 con el arreglo; 9/19 sin él** (la misma prueba, con el arreglo apartado) |
| 3 | Las 11 pruebas pendientes, separadas | **Hecha** | Una por una en el apartado 3 de este documento. **Dos eran defectos de verdad** (el FEFO y el cambio de zona principal del comercial); el resto eran expectativas desfasadas, y se han alineado con lo que el código hace y con lo que dicen los documentos |
| 4 | `postgresMajorVersion` y persistencia | **Comprobado** | `render.yaml` usa `postgresMajorVersion: "16"` (la clave `postgresVersion` no aparece más que en un comentario que explica el error). Disco de 5 GB con `storageAutoscalingEnabled: true`, base de pago (no caduca), `ipAllowList: []`. Blueprint validado contra el esquema oficial de la API de Render |
| 5 | Despliegue preparado en Render y GitHub | **Preparado** | `render.yaml` completo y validado; el instalador corre antes de cada despliegue (`preDeployCommand`) y **sale con código 0**; guion de verificación en producción (`infra/verificar-produccion.sh`); todos los commits locales listos para `main` |
| 6 | Plan de inicialización | **Hecho** | `docs/PLAN-INICIALIZACION.md`: qué se reconstruye solo, qué hay que volver a crear, en qué orden, quién lo aporta y cómo se comprueba |
| 7 | Copias automáticas externas y restauración probada | **Hecho** | Capa 1: exportación lógica diaria de Render. Capa 2: `pg_dump` diario a un almacén externo, con `sha256` y comprobación de que el volcado se lee. Capa 3: **simulacro de restauración ejecutado**: 88 tablas y 652 filas recuperadas, cuadrando con el original |
| 8 | Reinicio del servicio y persistencia de todos los módulos | **Hecho** | `server/tests/e2e-postgres-real.mjs` levanta la aplicación contra PostgreSQL de verdad, comprueba salud, login, escritura, **reinicio del proceso** y que los datos siguen ahí. `infra/verificar-produccion.sh` hace lo mismo contra la URL real en cuanto haya clave de API |
| 9 | Rol de almacén | **Hecho** | La decisión «recepción de mercancía y ajustes de stock: ADMIN y responsables de almacén expresamente autorizados, con registro de cada movimiento» es la migración **081**: el rol `ALMACEN` con 10 permisos exactos. Cada entrada y cada ajuste quedan en `stock_movements` y en `audit_log`. Verificado de extremo a extremo por `server/tests/rol-almacen.test.js` |
| 10 | Módulo comercial integrado en el ERP | **Hecho** | La decisión «mantener el módulo comercial integrado con el ERP» se aplica cambiando la comprobación, que ahora mide que la integración sea **correcta** (`server/tests/ayuda-integracion.mjs`). Y al mirarla apareció un defecto real: `com_perfiles.user_id` no estaba anclado a `users.id`. Corregido con la migración **082** |

---

## 3 · LAS PRUEBAS

### 3.1 · La suite entera, contra PostgreSQL de verdad

No se prueba con PGlite, que es el motor de las pruebas: se prueba con
**PostgreSQL 16**, que es el motor que se despliega. Probarlo contra otro motor
es probar otra cosa.

| | |
|---|---|
| Al empezar (con PGlite) | 27 correctas, 20 fallidas |
| Antes de este trabajo (contra PostgreSQL real) | 34 correctas, 11 fallidas |
| **Ahora** | **48 de 48 ficheros, 1193 comprobaciones, todas correctas** |

### 3.2 · Lo que se ha arreglado en el ERP (no en las pruebas)

| Defecto | Cómo se ha probado que estaba | Cómo se ha probado que ya no está |
|---|---|---|
| **Dos salidas a la vez cogían el mismo lote** y la segunda fallaba con «el lote está agotado» en vez de pasar al siguiente | La misma prueba nueva da 9 de 19 con el arreglo apartado | Da **19 de 19** con el arreglo puesto |
| **Dar de alta un comercial que ya tenía ficha con OTRA zona** fallaba con un 409 «ya existe un registro con esos datos», sin decir qué choca | El índice `uniq_comercial_zona_principal` rechazaba la segunda zona principal | Ahora la zona anterior deja de ser principal y la nueva se escribe en la misma transacción |
| **La web usaba `Math.random()`** para las claves de idempotencia | La prueba de interfaz lo detectaba | La clave se hace con un contador y la hora; la prueba sigue siendo estricta |
| **El instalador se caía con código 1**, y con él se caía el despliegue | `realinearSecuencias()` pedía la secuencia de cada tabla con `pg_get_serial_sequence(...)`, que **lanza un error** cuando la relación no tiene esa columna (`schema_migrations` no tiene `id`) | Base creada desde cero: 82 migraciones, 88 tablas, 68 secuencias realineadas, **código de salida 0** |
| **Un producto con el SKU mal elegido no podía recibir mercancía** | El prefijo del lote se deducía del segundo segmento del SKU, que puede empezar por un dígito («ALM-001» → «001»), y el CHECK `lots_code_check` exige letra al principio: la recepción moría con «Los datos no cumplen las reglas del sistema» | La deducción se salta al primer segmento cuando el segundo no vale, el alta del producto **avisa en el momento**, y si no hay prefijo posible el error es un 409 con código y con lo que hay que hacer. Prueba: `server/tests/prefijo-lote.test.js` |
| **El catálogo de comerciales no estaba anclado a su usuario** | `com_perfiles.user_id` sin clave foránea: se podían dar de alta comerciales fantasma, y al borrar un usuario el perfil quedaba huérfano, con sus clientes y sus pedidos sin comercial | Migración 082: clave foránea a `users.id` con borrado `RESTRICT`, para que borrar un comercial no se lleve su usuario ni el histórico de visitas |
| **El alta de producto y la numeración deducían el prefijo de dos maneras distintas** | Dos copias de la misma lógica que se podían apartar; entonces la serie creada y la serie numerada no eran la misma | Los dos usan ahora la misma función |

### 3.3 · Lo que era una prueba vieja y ya no lo es

| Prueba | Por qué fallaba | Qué se ha hecho |
|---|---|---|
| `region-zona`, `migracion-028`, `zonas-consultas`, `integracion-servidor` | Contaban 9 zonas cuando hay 12: **9 regiones de Mali + 3 sectores de Bamako** (migración 036) | Se cuenta lo que hay, con el porqué escrito en la prueba |
| `precision-dinero` | Pedía un tipo de cambio del 31-10-2026, la fecha en que la escribió su autor. La base se instala HOY, así que esa fecha no tiene ninguna tasa detrás | La prueba lee de la base la fecha real de la tasa y calcula las fechas |
| `comerciales-nucleo` | Se contradecía a sí misma: le ponía un objetivo a un comercial y luego comprobaba que no tuviera ninguno (el periodo cruzaba el mes en curso) | El objetivo va al mes que viene; y la mutación que rompía una vista que el código ya no lee, ahora rompe el dato de verdad |
| `alta-y-puntos` | Necesitaba clientes de demostración que la migración 073 borró, y comparaba un `Date` con un texto (siempre falso) | La prueba se crea su propia cartera y compara fechas como fechas |
| `comerciales-api` | El servidor de pruebas arrancaba contra **otra base** que el proceso que preparaba los datos: por eso el login fallaba con «usuario o contraseña incorrectos» | El servidor usa la misma base, con un opt-in explícito (`SAHEL_BD_EXTERNA=1`) |

### 3.4 · Lo que estaba en rojo: ya no queda nada

La última partida en rojo eran **48 comprobaciones** de las pruebas 027, 028 y
`zonas-consultas`, y todas eran **el mismo asunto**: la contradicción entre la
migración 006 y la comprobación 027 sobre las claves foráneas del módulo
comercial.

**Decisión tomada el 12 de diciembre de 2026: «Mantener el módulo comercial
integrado con el ERP».** Así que no se quitan las claves foráneas: se cambia la
comprobación, que ahora mide que la integración sea **correcta** y no que el
ERP quede atado al módulo.

| Regla | Resultado medido |
|---|---|
| El ERP no depende del módulo para borrar lo suyo | Las **2** claves foráneas del ERP hacia `com_*` son `SET NULL` |
| El módulo no borra en cascada nada del ERP | **0 de 18** en `CASCADE` |
| El módulo solo lee del ERP | 4 tablas del ERP declaradas, las 4 de SOLO LECTURA |
| El catálogo de comerciales anclado a su usuario | Clave foránea a `users.id`, y **0** comerciales apuntando a un usuario inexistente |

La comprobación vive ahora en un solo sitio (`server/tests/ayuda-integracion.mjs`)
y la usan las tres pruebas. Al mirarla aparecieron **dos defectos reales**, que
están en el apartado 3.2.

---

## 4 · LO QUE QUEDA PENDIENTE

### 4.1 · Lo que depende de ti (no se puede hacer sin autorización)

| # | Tarea | Por qué está parada |
|---|---|---|
| 1 | **Aplicar el `render.yaml` en Render** | La API de Render sin clave devuelve 401. Con clave, se aplica en un clic: el servicio web, la base de pago, la tarea programada y el disco |
| 2 | **Subir los commits a `main`** | `git push` pide credenciales de GitHub y este entorno no las tiene. Los commits están hechos, verificados y en el repositorio local |
| 3 | **Contratar los planes de pago** (≈ 14,52 $/mes) | Requiere tu tarjeta y tu aprobación explícita |
| 4 | **Poner `ADMIN_PASSWORD` y `ADMIN_EMAIL` en el panel** | Van en el panel de Render, nunca por el chat ni en el repositorio |
| 5 | **Dar de alta el almacén externo de copias** | Necesitas la cuenta (R2, Backblaze B2 o S3) y sus credenciales: `COPIA_S3_ENDPOINT`, `COPIA_S3_BUCKET`, `COPIA_S3_REGION`, `COPIA_S3_CLAVE`, `COPIA_S3_SECRETO` |
| 6 | **Poner el webhook de avisos** (`ALERTA_WEBHOOK`) | Para enterarte de que una copia ha fallado antes de que te enteres por el camino difícil |
| 7 | **Decidir si se recargan los datos antiguos** | Ver 5.2. Las otras dos decisiones de negocio ya están tomadas y aplicadas |

### 4.2 · Lo que está listo y solo espera el despliegue

| Tarea | Dónde está |
|---|---|
| Reinicio automático si la base no contesta | `healthCheckPath: /api/health` (la salud **mira la base**) y el watchdog de Render |
| Aviso cuando algo falla | `infra/vigilancia.sh` + el webhook |
| Comprobación de producción repetible | `infra/verificar-produccion.sh` (lee, comprueba y dice la verdad; con `RENDER_API_KEY` además reinicia el servicio y comprueba que los datos siguen ahí) |
| Publicación completa en un comando | `infra/publicar.sh`: sube los commits a `main`, lee el estado real en Render, reanuda el servicio, crea `sahel-db` con disco, pone las variables, lanza el despliegue y verifica. Con `--simular` enseña lo que haría sin tocar nada |
| Integración continua | `.github/workflows/pruebas.yml`, con dos trabajos: PostgreSQL real y PGlite |
| Simulador de restauración semanal | `infra/drill-restauracion.sh` (ya ejecutado: 88 tablas, 652 filas) |
| Instalador de base nueva | `server/src/db/cli-instalar.js` (82 migraciones, 88 tablas, 196 permisos, 8 roles). **Sale con código 0**, que es lo que necesita el `preDeployCommand` de Render |
| Alta del primer administrador | `npm run crear-admin` o la variable `ADMIN_PASSWORD` en el despliegue |
| Documentación de operación | `docs/RECUPERACION-Y-OPERACION.md` |

### 4.3 · Lo que queda para después de que el ERP esté en marcha

Esto no bloquea nada y no se ha hecho porque necesita un ERP ya funcionando:

| Tarea | Nota |
|---|---|
| Cargar los datos reales de la fábrica | El plan de inicialización (`docs/PLAN-INICIALIZACION.md`) dice qué hace falta y en qué orden |
| Probar con usuarios reales | Las pruebas de aceptación (`comerciales.test.mjs`, `comisiones.test.mjs`) necesitan el servicio público y credenciales reales; están excluidas de la CI a propósito |

---

## 5 · LO QUE NECESITO DE TI

### 5.1 · Las autorizaciones técnicas

| # | Qué | Dónde se usa | Por qué no puede ir por otro sitio |
|---|---|---|---|
| 1 | **Clave de API de Render** (`rnd_...`) | Panel → Settings → API Keys → Create API Key. Da acceso a leer el estado real del servicio y de la base, y a aplicar el blueprint y reiniciar. Es revocable cuando quieras. **Guárdala en el gestor de secretos** con `secret create --name=RENDER_API_KEY --value=...`, nunca en el chat |
| 2 | **Acceso de escritura a GitHub** | GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained*, con permiso **Contents: Read and write** sobre `moussacansado-create/sahel-erp-`. O las llaves SSH en `~/.ssh`. Guárdalo en el gestor de secretos con `secret create --name=GITHUB_TOKEN --value=...` |
| 3 | **Tarjeta y aprobación del gasto** (≈ 14,52 $/mes) | Render | Es el gasto que has pedido que no se generase sin tu aprobación |
| 4 | **`ADMIN_PASSWORD`** | Panel de Render → Environment | Contraseña del primer administrador. **No la mandes por el chat**: ponla tú en el panel |
| 5 | **Credenciales del almacén externo** (`COPIA_S3_*`) | Panel de Render → Environment (tarea programada) | Credenciales con permiso de escritura y borrado **solo** en ese cubo |
| 6 | **`ALERTA_WEBHOOK`** | Panel de Render → Environment | Un webhook de Telegram, Discord o Slack |

### 5.2 · La decisión de negocio que queda

Las dos primeras ya están tomadas, y aplicadas:

| # | Pregunta | Decisión | Dónde está hecho |
|---|---|---|---|
| 1 | **¿Quién recibe la mercancía y ajusta el stock?** | «ADMIN y responsables de almacén expresamente autorizados, con registro de cada movimiento» | Migración **081**: rol `ALMACEN` con 10 permisos exactos. Cada entrada y cada ajuste quedan en `stock_movements` y en `audit_log`. El permiso existe y hay que **darlo** a quien lo lleve |
| 2 | **¿El módulo comercial se desata del ERP?** | «Mantener el módulo comercial integrado con el ERP» | Comprobación nueva (`server/tests/ayuda-integracion.mjs`) y migración **082** |

Y queda una:

| # | Pregunta | Opciones | Qué se ve si no se decide |
|---|---|---|---|
| 3 | **¿Se recargan los datos antiguos?** | A: si el ERP antiguo sigue vivo, se leen por su API y se cargan · B: se empieza con la configuración mínima (cajas, envases, recetas, precios y existencias) | La base nueva arranca vacía de datos de empresa, como está previsto en el plan de inicialización |

**Esta no bloquea el arranque**, y no se puede decidir bien antes de ver si el
ERP antiguo responde. El plan de qué se carga y en qué orden está en
`docs/PLAN-INICIALIZACION.md`.

## 6 · EL DÍA QUE ME DES EL VISTO BUENO

Esto es exactamente lo que haría, en este orden, para que la URL de siempre
sirva el ERP de verdad:

1. **Comprobar el estado real** de `sahel-erp` y de `sahel-db` en Render con la
   clave de API, y leer el motivo de la suspensión (sin tocar nada todavía).
2. **Subir los commits a `main`** y comprobar que el repositorio remoto queda
   igual que el local.
3. **Aplicar el `render.yaml`**: base de pago con disco, servicio web con la
   salud mirando la base, y la tarea programada de la copia diaria.
4. **Poner las variables** en el panel: `ADMIN_PASSWORD`, `ADMIN_EMAIL`,
   `ADMIN_NAME` y las del almacén externo. El `JWT_SECRET` lo genera Render.
5. **Primer despliegue**: las 82 migraciones se aplican antes de que arranque
   la versión nueva (`preDeployCommand`).
6. **Verificar** con `infra/verificar-produccion.sh`: salud, base, login,
   usuarios, una escritura de prueba, los nueve módulos principales, el estado
   en Render y la limpieza de la prueba.
7. **Reiniciar el servicio** y volver a comprobar: los datos tienen que seguir
   ahí después del reinicio.
8. **Probar las copias**: generar un volcado, restaurarlo en una base temporal y
   comparar tabla por tabla.
9. **Ejecutar el simulacro de restauración** y el vigilante, y comprobar que
   los avisos llegan.

Al final te digo qué ha pasado, con lo que ha pasado de verdad, incluido lo que
no haya podido comprobar.

---

## 7 · LO QUE NO SE HA HECHO, Y POR QUÉ

| No se ha hecho | Por qué |
|---|---|
| No se ha borrado, reseteado ni sustituido ninguna base de datos | Tu instrucción. La base antigua ya no existe en Render y no hay ninguna otra que tocar |
| No se ha contratado ningún plan ni generado ningún gasto | Tu instrucción. El coste está arriba, a la espera |
| No se ha cambiado la URL, el proyecto ni la arquitectura | Tu instrucción. El servicio se llama `sahel-erp` y la URL sigue siendo `https://sahel-erp.onrender.com` |
| No se ha publicado nada en Render ni en GitHub | Falta tu aprobación. Nada de esto se aplica sin ella |
| No se ha tocado ninguna migración ya aplicada | Las migraciones son inmutables: el corrector del FEFO es la **080**, nueva. Las correcciones que no necesitan migración están en el código |
| No se ha escrito ninguna credencial en el repositorio | `JWT_SECRET` lo genera Render; `ADMIN_PASSWORD` va en el panel |
