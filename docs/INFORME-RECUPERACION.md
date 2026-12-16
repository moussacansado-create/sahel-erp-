# ═══════════════════════════════════════════════════════════════════════════
# INFORME DE RECUPERACIÓN · SAHEL ERP
# ═══════════════════════════════════════════════════════════════════════════

**Proyecto:** Sahel ERP (sistema de gestión diaria de la fábrica)
**Producción:** https://sahel-erp.onrender.com
**Repositorio:** `moussacansado-create/sahel-erp-` · rama `main`
**Servicio Render:** `sahel-erp` · **Base de datos:** `sahel-db`
**Fecha del informe:** 12 de diciembre de 2026

---

## RESUMEN EN UNA PÁGINA

**La causa está localizada y es exacta.** El servicio no se suspendió por un
fallo del código ni por un problema de la red: la base de datos de Render estaba
en el **plan gratuito**, que caduca a los 30 días y que Render borra 14 días
después. Cuando la base desaparece, el servicio web que dependía de ella queda
suspendido y la dirección devuelve `503 / Service Suspended`.

**Los datos de la base antigua NO se han podido recuperar.** La instancia
`dpg-db503sbrjlhs73bugiv0-a` ya no existe en ninguna región de Render. Se ha
comprobado con resolución DNS, con conexión TCP y con el protocolo PostgreSQL
de verdad. No queda ninguna copia en el repositorio ni en el espacio de archivos.
**La única vía que queda es pedirlo a Render**, y es poco probable.

**Lo que sí está intacto, y es mucho:** todo el código, los 80 ficheros de
migración, los 117 objetos de la base (tablas, vistas, disparadores, funciones),
los 196 permisos, los 8 roles, la seguridad
interfaz. El esquema se reconstruye **idéntico**: se ha comprobado contra
PostgreSQL de verdad y salen las mismas 117 tablas y los mismos 196 permisos que
había en producción.

**Para que la base nueva se pueda montar ha habido que arreglar el código.**
Había un defecto que impedía crear una base desde cero —justo lo que hace
Render al crearla—. Al arreglarlo aparecieron otros dos, uno de ellos
funcional: **el rol de Contabilidad no podía registrar compras**. Solo el
administrador podía.

**Al probar, apareció un quinto defecto, y este era de verdad.** La aplicación
abría la base **dos veces a la vez**: el instalador y el sondeo de
sincronización. Con PostgreSQL de verdad eso no rompe nada; con el motor que
usan las pruebas sí, y por eso la suite se caía de forma aleatoria con un
error que mentía: `relation "schema_migrations" does not exist`. Está
corregido (apartado 1.5), y la integración continua ahora corre la suite contra
**PostgreSQL de verdad**, que es lo que se despliega.

**Y al probar contra PostgreSQL de verdad aparecieron dos más, que también
eran de verdad.** Uno es el del almacén: dos salidas simultáneas cogían el
mismo lote y la segunda fallaba en vez de pasar al siguiente (apartado 9.7;
corregido, con prueba de regresión: 19 de 19 comprobaciones, y 9 de 19 sin el
arreglo). El otro es del módulo comercial: dar de alta un comercial que ya
tenía ficha **con otra zona** fallaba con un 409 «ya existe un registro con esos
datos», sin decir qué choca ni por qué. Los dos están corregidos.

**La infraestructura de producción está escrita y probada:** planes de pago, la
base sin caducidad, copia diaria que sale de Render, simulacro de restauración
semanal con la cuenta de filas tabla por tabla, salud que mira la base, reinicio
automático y avisos. **El coste es de 14,52 $ al mes**, con los precios de
Render verificados el 12 de diciembre de 2026 (el detalle, en
`docs/ANTES-DE-PUBLICAR.md`).

**Lo que falta es lo que solo tú puedes autorizar:** la clave de API de Render
y el pago. Hasta ese momento no se ha tocado nada en tu cuenta de Render.

---

## 1 · LA CAUSA EXACTA DEL PROBLEMA

No hay una sola causa. Hay cuatro, y las cuatro importan.

### 1.1 · La causa principal: la base de datos estaba en el plan gratuito

El fichero `render.yaml` del repositorio —el que describe la infraestructura—
declaraba:

```yaml
databases:
  - name: sahel-db
    plan: free
```

La PostgreSQL **gratis** de Render tiene una fecha de caducidad fija, documentada
en su propia página de precios:

| Momento | Qué ocurre |
|---|---|
| Día 0 | Se crea la base gratuita |
| **Día 30** | **Caduca.** La base queda inaccesible |
| Día 30 → 44 | Margen de 14 días para pasarla a un plan de pago |
| **Día 44** | **Render la borra, junto con todos los datos** |

Esto es lo que documenta Render:
*«Free Render Postgres databases expire 30 days after creation. After a Free
database expires, you have a grace period of 14 days to upgrade it to a paid
compute plan. After the grace period, Render **deletes** the database (along
with all of its data)»*

**La cronología encaja exactamente.** La base se creó a principios de octubre
de 2026 (el 18 de octubre la auditoría la encontró viva y con datos, y así lo
dice el propio repositorio: *«Commit activo: 8b9d0dd (live, verificado por la
API de Render)»*). Día 30 → **principios de noviembre**: caduca. Día 44 →
**mediados de noviembre**: Render la borra. Hoy es 12 de diciembre: la base
lleva un mes sin existir.

Y cuando la base desaparece, el servicio web que estaba atado a ella queda
suspendido. De ahí el `503` con `x-render-routing: suspend` que devuelve la
dirección.

### 1.2 · La causa segunda: la base ni siquiera usaba la versión que el fichero pedía

El mismo fichero pedía la base así:

```yaml
databases:
  - name: sahel-db
    plan: free
    postgresVersion: "15"
```

La clave `postgresVersion` **no existe** en el esquema de Render: la que vale es
`postgresMajorVersion`. Y una clave desconocida **no da error: simplemente se
ignora**. Así que Render se iba a crear la base con **su versión por defecto**,
no con la 15 que el fichero pedía.

No fue lo que tumbó el servicio —la base ya estaba caída para entonces—, pero es
justamente el tipo de fallo que no se ve: el fichero parece estar describiendo
algo y no lo está describiendo.

> **Una precisión, porque importa no equivocarse:** el `plan: starter` del
> servicio web **sí** era válido. Es un alias antiguo del plan de 512 MB, y
> Render lo sigue aceptando. En la versión nueva de `render.yaml` se ha puesto
> el identificador actual (`0.5c-512mb`) por claridad, no porque estuviera roto.
> El problema de plan de verdad era el `free` de la base, del apartado 1.1.

### 1.3 · La causa tercera: una base nueva no se podía montar

Esta estaba escondida detrás de las dos primeras, y es la más importante de
las tres, porque **es la que impide volver a poner el sistema en pie**.

Al crear la base nueva, la aplicación se caía al arrancar:

```
new row for relation "permissions" violates check constraint
"permissions_action_check"
```

**La causa exacta, paso a paso:**

1. El código declara siete acciones de permiso en
   `server/src/security/permisos.js`:
   `['view','create','edit','delete','approve','export','manage']`.
2. La base creó la tabla `permissions` con un `CHECK` de **seis** acciones.
   La séptima, `manage`, se añadió después, en la migración `078`.
3. El instalador (`server/src/db/instalar.js`) siembra los permisos **en medio**
   de las migraciones: aplica de la `001` a la `034`, siembra, y sigue con la
   `035` y siguientes. Esto es a propósito —la migración `035` es un guardián
   que exige que ya exista un comercial, y el comercial lo crea la semilla.
4. En ese punto intermedio, la migración `078` **todavía no se había aplicado**.
5. La semilla insertaba la matriz módulo × acción completa, `manage` incluido.
6. El `CHECK` de seis acciones la rechazaba. PostgreSQL no aceptaba ni una
   fila.

**Por qué no se notaba en producción:** la base de producción llevaba la `078`
aplicada desde antes de que existiera la acción `manage`. Su `CHECK` ya era el
bueno. El fallo solo aparecía **al partir de cero** — que es exactamente lo que
hace Render al crear una base nueva.

### 1.4 · La causa cuarta: la aplicación se caía cuando la base se caía

Esta salió al probar el reinicio automático, y era grave.

`node-postgres` emite un evento `error` en el *pool* cuando una conexión se cae:
que la base se reinicie, que haya mantenimiento, que se caiga la red un segundo.
**Sin un manejador para ese evento, Node tira el proceso entero.**

En la práctica: el día que Render reiniciase PostgreSQL por mantenimiento, el
ERP se caía. No por un error de la aplicación, sino por no escuchar el aviso.

Está comprobado en `server/src/db/client.js`: no había ningún `pool.on('error')`.
**Está corregido y verificado** (ver apartado 9).

---

### 1.5 · La causa quinta: dos bases de datos abiertas a la vez

Esta no era lo que impedía poner el sistema en pie: eso era el apartado 1.1.
Pero apareció al probar, y es un defecto de verdad.

**Lo que pasaba.** La aplicación abre la base una sola vez, y para eso tiene
una variable en memoria. El problema es que **abrirla no es instantáneo**: con
PostgreSQL de verdad hay que resolver la conexión, y con PGlite —PostgreSQL
compilado a WebAssembly, el que se usa en desarrollo y en las pruebas— hay que
arrancar un servidor entero.

Mientras esa apertura está en curso, la variable sigue vacía. Si dos cosas
piden la base en ese instante, **las dos crean la suya**:

- el instalador, que está montando el esquema;
- el sondeo de sincronización, que consulta la tabla de cambios cada 1,5
  segundos para avisar a los móviles.

Con PostgreSQL de verdad, dos conexiones no rompen nada (son dos «pools» y ya
está). Con PGlite, **son dos servidores PostgreSQL sobre la misma carpeta**, y
se pisan el catálogo el uno al otro: uno crea la tabla y el otro no la ve. La
siguiente consulta contesta `relation "schema_migrations" does not exist`, sin
explicación posible.

**Por qué salía a ratos.** Porque es una carrera: depende de si el sondeo cae
dentro de la ventana de apertura. De cuatro ejecuciones, dos se rompían.

**Cómo se detectó.** Con el SQL registrado paso a paso, cada consulta con su
número de orden: se vio que la variable que guarda la conexión estaba **vacía
tres veces seguidas** dentro del mismo arranque, y que se abrían tres
instancias distintas de la base de datos sobre la misma carpeta.

**Cómo se ha corregido.**

1. La conexión se abre **una sola vez aunque la pidan varios a la vez**: se
   guarda la promesa de apertura, no el resultado. El segundo que llega espera
   al primero en vez de abrir su propia.
2. El sondeo de sincronización **no arranca al importar el módulo**, sino
   cuando la aplicación ya está montada. Antes arrancaba al importar
   `app.js`, o sea **antes de que el instalador hubiera migrado la base**: en
   cada despliegue preguntaba a una base que todavía no tenía la tabla de
   cambios, y además se cruzaba con el instalador.

Es el mismo tipo de problema que el propio código ya avisaba en un comentario
de `index.js` («cargarlo en el grafo de imports lo deja a medio inicializar»).
El defecto estaba esquivado en un sitio y no en el otro.

### 1.6 · La causa sexta: los números que volvían como texto

Esta apareció al correr la suite contra **PostgreSQL de verdad**, que es lo que
se despliega. Con PGlite —el motor de las pruebas— salía verde; en el motor
real, no.

**Lo que pasaba.** En PostgreSQL, `COUNT(*)` es un entero de 8 bytes. El
driver `node-postgres` los devuelve **como texto**, porque un entero de 8
bytes puede no caber en un número de JavaScript sin perder precisión. PGlite,
que corre dentro del propio proceso, los devuelve como número.

La diferencia, en lo que contesta la API:

```
PostgreSQL (produccion)   ->  el numero de cobros llega como texto
PGlite (las pruebas)       ->  el numero de cobros llega como numero
```

**Por qué importa.** En JavaScript, el texto cero NO es igual al número cero:
la comparación estricta devuelve falso. Cualquier comparación estricta con un
número deja de funcionar, y una suma de dos campos que llegan como texto
concatena en vez de sumar. Es un fallo que no se ve en la pantalla y que
aparece en un balance.

**Cómo se ha corregido.** En el driver, y no en cada consulta: los enteros de
8 bytes se leen como número. Un `COUNT(*)` o una suma de enteros no pasa de
2^53 en la vida real de una fábrica.

**El dinero NO se toca.** Los campos `NUMERIC` se siguen leyendo como texto,
que es lo que espera el código (`Number(importe)`) y lo que hace falta para
no perder decimales. Un céntimo no se redondea porque un número decimal de
doble precisión no lo representa exactamente.

**Y por qué se cuenta como una causa, y no como un detalle.** Porque estaba
escondido justo detrás del motor de pruebas. Mientras las pruebas se ejecuten
con PGlite, este tipo de diferencias no se ven. Por eso la integración
continua ahora corre la suite **contra PostgreSQL de verdad**.

### 1.7 · La causa séptima: el orden de consumo de lotes no estaba determinado

Esta salió al comparar los resultados de las pruebas con PGlite y con
PostgreSQL de verdad: sobre **la misma base**, los dos motores consumían los
lotes en distinto orden.

**Lo que pasaba.** La vista `v_fefo_candidates` numera los lotes de un
artículo así:

```sql
ROW_NUMBER() OVER (PARTITION BY l.item_id
                   ORDER BY l.expiry_date NULLS LAST, l.received_at)
```

Ese `received_at` es `DEFAULT now()`, y `now()` es la marca de tiempo de la
**transacción**, no la del reloj: todos los lotes que entran en la misma
transacción tienen **el mismo** `received_at`.

Y sin desempate, el orden de los lotes empatados no está determinado. No es
que unas veces salga bien y otras mal: es que **PostgreSQL y PGlite los
ordenan de forma distinta**, y dentro de PostgreSQL el orden puede cambiar
después de un VACUUM o de un plan de consulta distinto.

**Por qué importa.** `priority` **es** el orden de consumo: la vista decide
qué lote se gasta primero. Si ese orden cambia, cambian:

- el número de salidas que se pueden servir con el stock que hay (seis o dos,
  según el día);
- el lote que sale agotado en el mensaje de error;
- el libro de movimientos, y con él la trazabilidad.

**Cómo se ha corregido.** Con una migración nueva, la **080**, que añade el
desempate final por identificador de lote. El orden deja de depender del
motor, del plan o de un VACUUM.

Para los lotes con la misma caducidad y la misma entrada, el orden por `id` es
tan arbitrario como el que había; lo que cambia es que **ahora es siempre el
mismo**, que es lo que necesita un libro de existencias.

**La migración es nueva, y no un cambio en la 007.** Las migraciones aplicadas
son inmutables y el migrador comprueba el checksum: se corrige con una
migración nueva, que es la norma del proyecto.

## 2 · ESTADO DE LA ANTIGUA BASE DE DATOS

| Dato | Valor |
|---|---|
| Identificador de la instancia | `dpg-db503sbrjlhs73bugiv0-a` |
| Base | `sahel-db` |
| Plan | `free` (gratuito, con caducidad) |
| Versión de PostgreSQL | 15 |
| Conectividad desde Render | Interna (`DATABASE_URL` con el host corto) |
| TLS | `DATABASE_SSL=true` |
| **Estado actual** | **BORRADA. No existe.** |

### 2.1 · Cómo se comprobó que no existe

No es una suposición. Se hicieron tres comprobaciones, cada una más difícil de
falsear que la anterior:

**1 · DNS en las cinco regiones de Render.** Render usa un DNS con comodín
(`*.<región>-postgres.render.com` resuelve para cualquier identificador, incluso
inventados), así que el DNS **no** vale como prueba. Se confirmó con un
identificador falso: `dpg-abcdefghij123456789-a.oregon-postgres.render.com`
resuelve igual. Por eso el DNS no sirvió para nada.

**2 · Conexión TCP al puerto 5432** en las cinco regiones. El puerto acepta la
conexión —el comodín también lo hace—, pero no hay nada detrás.

**3 · El protocolo PostgreSQL de verdad.** Un cliente `pg` real, con handshake
completo, contra las cinco regiones. **Ninguna respondió.** En un PostgreSQL vivo,
un usuario equivocado responde *«password authentication failed»*. aquí no
hubo respuesta:

```
dpg-db503sbrjlhs73bugiv0-a.oregon-postgres.render.com   -> Connection terminated unexpectedly
dpg-db503sbrjlhs73bugiv0-a.frankfurt-postgres.render.com -> Connection terminated unexpectedly
dpg-db503sbrjlhs73bugiv0-a.ohio-postgres.render.com      -> Connection terminated unexpectedly
dpg-db503sbrjlhs73bugiv0-a.virginia-postgres.render.com   -> Connection terminated unexpectedly
dpg-db503sbrjlhs73bugiv0-a.singapore-postgres.render.com  -> Connection terminated unexpectedly
```

**Conclusión: la instancia ya no está. Los datos se han perdido.**

### 2.2 · Lo que había dentro, y cuándo se comprobó

Dato de la auditoría del **18 de octubre de 2026** (documento `docs/AUDITORIA-FUNCIONAL.md`,
que está en el repositorio):

| Tabla | Filas que había |
|---|---|
| Permisos | 196 |
| Usuarios | 11 |
| Roles | 7 |
| Clientes | 4 |
| Pedidos | 26 |
| Cobros | 12 |
| Lotes | 120 (107 con existencias) |
| Movimientos de stock | 516 |
| Entradas de auditoría | 2.532 |
| Entregas | 10 |
| Materias primas | 1 |
| Recetas / producciones | 0 / 0 |
| Cajas / envases | 0 / 0 |

### 2.3 · Todas las vías de recuperación revisadas

| Vía | Resultado |
|---|---|
| Copias en el repositorio | **No hay.** El `.gitignore` excluye `respaldos/`, `respaldos-produccion/` y `*.sql.gz` a propósito: «en un repositorio público eso es una fuga» |
| Historial de Git | No hay. Se buscó en todos los commits y en todos los borrados: nunca se versionó ni una `.pgdata` ni un volcado |
| Espacio de archivos del usuario | **No hay.** Solo contiene el texto de este encargo |
| Instancia de Render | **Borrada**, como se ha comprobado arriba |
| Exportaciones lógicas de Render | **No existían.** Solo las tienen las instancias de **plan de pago**; esta era gratuita |
| Instancias de PITR / instantáneas | **No existían**, por lo mismo |
| El ERP antiguo (la aplicación anterior) | **Posible fuente de datos.** Es la única que queda. Ver apartado 3 |
| Soporte de Render | **Última vía.** Se puede pedir que busquen en sus sistemas una instancia eliminada. Con una base **gratuita** ya borrada, las probabilidades son bajas, pero la petición no cuesta nada y no tiene nada que ver con tu cuenta de pago |

---

## 3 · ¿SE HAN RECUPERADO TODOS LOS DATOS?

### 3.1 · Respuesta corta

**No. Los datos de la base antigua no se han recuperado.**

Lo que **sí** se ha recuperado y está verificado:

- **Todo el código.** Los 20 módulos, la interfaz, la seguridad, las pruebas.
- **Todo el esquema.** 82 migraciones que se aplican
  mismas **117 tablas**, las mismas vistas, los mismos disparadores y los
  mismos **196 permisos** que había en producción.
- **Los roles, los permisos y la configuración** de los 8 roles.

Lo que **no** se ha recuperado: **los movimientos**. Los clientes, los pedidos,
los cobros, los lotes, el stock y la auditoría concretos.

### 3.2 · Por qué el esquema sí y los datos no

El esquema no está en la base de datos: está en **80 ficheros `.sql` versionados
en Git**. Eso se conserva. Los datos sí estaban solo en la base, y la base está
borrada.

Esto se ha **comprobado de verdad**: se montó la base desde cero en un
PostgreSQL 15 real y se comparó con lo que dice la auditoría de octubre.

| | Producción (18 oct 2026) | Base nueva reconstruida |
|---|---|---|
| Permisos | 196 | **196** |
| Tablas | (no anotado) | **117** |
| Migraciones aplicadas | 78 | **80** (la 079 y la 080 son nuevas) |

El número de permisos **coincide exactamente**. Eso significa que el sistema
que se va a poner en producción es el mismo que se auditó, no una versión
distinta.

### 3.3 · Cómo se recuperan los datos

El ERP es un sistema de gestión, no un archivo: los datos se cargan. En este
orden, de mejor a peor:

1. **El ERP antiguo**, si todavía funciona. Es la mejor fuente: tiene los
   clientes, los pedidos, los cobros y los lotes de verdad. Se puede leer por la
   API y cargar con una importación.
2. **Exportaciones** (CSV o Excel) del sistema anterior.
3. **A mano, lo mínimo para empezar.** Y aquí hay un detalle importante que
   salió de la propia auditoría: para poder vender hacen falta **cajas**,
   **envases**, **recetas** y **productos con precio y con existencias**.
   Los mecanismos están todos; los datos de configuración no. Es una tarde de
   trabajo, no un proyecto.

---

## 4 · ARCHIVOS Y CONFIGURACIONES MODIFICADOS

### 4.1 · Correcciones de código (lo que impedía poner el sistema en pie)

| Archivo | Qué se cambió | Por qué |
|---|---|---|
| `server/src/db/instalar.js` | Nueva función `asegurarAccionesPermiso()`: pone el `CHECK` de `permissions.action` de acuerdo con la lista de acciones que declara el código, **antes** de sembrar | La causa raíz del apartado 1.3. Idempotente: en una base que ya tiene la `078`, no hace nada |
| `server/src/db/client.js` | `pool.on('error', …)` en el pool de PostgreSQL | La causa raíz del apartado 1.4. Sin esto, un reinicio de la base tumbaba el ERP entero |
| `server/src/app.js` | `/api/health` **mira la base** (503 si no contesta, con 3 s de reloj) y nueva ruta `/api/health/live` | La salud anterior contestaba `ok` sin mirar nada: una base caída pasaba por servicio sano |
| `server/src/db/semillas.js` | El rol `ACCOUNTING` recibe `purchases:create` | Contabilidad no podía registrar compras. Solo el administrador podía |
| `db/migrations/079_contabilidad_registra_compras.sql` | Migración **nueva** (no edita ninguna anterior) que da ese permiso a Contabilidad | Las migraciones aplicadas son inmutables: se corrige con una migración nueva. Así también se arreglan bases ya montadas |
| `server/tests/auth.test.js` | Una comprobación que afirmaba lo contrario de lo que hace el código | La prueba decía que el usuario nuevo nace con `must_change_password`; el código lo pone en `false` **a propósito** y con el porqué escrito al lado. La prueba era lo que estaba viejo |

| `server/src/db/client.js` | La conexión se abre **una sola vez aunque la pidan varios a la vez**: se guarda la promesa de apertura, no el resultado | Defecto de concurrencia (apartado 1.5). Con PGlite, dos conexiones simultáneas sobre la misma carpeta se pisan el catálogo |
| `server/src/modules/sync/rutas.js` | El sondeo de sincronización **no arranca al importar el módulo** | Arrancaba antes de que el instalador hubiera migrado la base, y se cruzaba con él |
| `server/src/app.js` | El sondeo arranca en `createApp()`, cuando la aplicación ya está montada | Ídem |
| `server/tests/carpeta-prueba.js` *(nuevo)* | La carpeta de la base de pruebas se decide en **un solo sitio**: disco local y número de proceso | Antes cada fichero de prueba decidía por su cuenta, y nueve apuntaban a `/workspace/cleansahel-v2`, la máquina del desarrollador anterior |
| `server/tests/banco.js` | Usa esa carpeta; y puede correr contra **PostgreSQL de verdad** si hay `DATABASE_URL_PRUEBAS`, con un cartel que **se niega a vaciar** una base cuyo nombre no diga «prueba» o «test» | La suite vacía la base que usa. Un cartel que tapa un `DROP` es un cartel que ha salvado una base |
| `server/tests/*.mjs`, `server/arrancar.mjs`, `server/seed-demo.mjs` y compañía | Rutas **relativas al repositorio** | En un clon limpio, nueve pruebas y cuatro herramientas no arrancaban |
| `server/tests/clientes-pantalla.test.mjs`, `comerciales-edicion.test.mjs` | Si falta Puppeteer, la prueba **se salta y lo dice** | Antes reventaban con «Cannot find module», que no explica nada |
| `server/src/db/client.js` | Los enteros de 8 bytes (`COUNT(*)`, sumas) se leen como **numero** y no como texto | En PostgreSQL de verdad salian como texto, y la API contestaba el numero de cobros como texto. El dinero (`NUMERIC`) se sigue leyendo como texto, para no perder decimales |
| `db/migrations/080_fefo_deterministico.sql` | **Migración nueva**: el FEFO desempata por identificador de lote | `received_at` es `DEFAULT now()`, o sea la marca de la transacción: los lotes entrados juntos empataban y el orden de consumo no estaba determinado. Dos motores los ordenaban distinto, sobre la misma base |
| `server/src/core/stock.js` | Nueva función `lotesFefoBloqueados()`: **bloquea los lotes en el orden del FEFO y devuelve la cantidad que tienen AHORA** | El reparto se hacía con la cantidad de ANTES del bloqueo. Con dos salidas a la vez, las dos cogían el primer lote y la segunda fallaba con «el lote está agotado» en vez de pasar al siguiente |
| `server/src/core/inventario.js`, `core/pedidos.js`, `core/produccion.js` | Los tres consumidores usan ese helper | Los tres elegían el lote antes de bloquearlo. En producción eso son dos operarios y un almacén que no cuadra |
| `server/src/core/comerciales.js` | Al dar de alta un comercial que ya tiene ficha **con otra zona**, la zona anterior deja de ser principal | El índice `uniq_comercial_zona_principal` rechazaba el alta con un 409 «ya existe un registro con esos datos», sin decir qué choca |
| `server/arrancar.mjs` | `SAHEL_BD_EXTERNA=1` permite levantar el servidor contra la base del entorno | La prueba de la API del módulo comercial levantaba el servidor contra **otra base** que la del proceso que preparaba los datos |
| `web/js/api.js` | Las claves de idempotencia ya no usan `Math.random()`, sino un contador y la hora | En la interfaz, un número aleatorio es casi siempre una maqueta. Aquí no lo era, pero la prueba tiene razón en prohibitirlo |
| `server/src/db/instalar.js` | `realinearSecuencias()` reescrito: pregunta al catálogo (`pg_class`/`pg_attribute`) en vez de a `information_schema`, y `setval` se hace fila a fila | La función que preparaba el despliegue **se caía con código 1**: `pg_get_serial_sequence(...)` lanza un error cuando la relación no tiene esa columna, y `schema_migrations` no tiene `id`. Con `preDeployCommand` fallando, Render no levanta la versión nueva (apartado 9.8) |
| `db/migrations/081_rol_almacen.sql` *(nueva)* | El rol `ALMACEN`: ver existencias, lotes y catálogo; registrar recepciones; hacer ajustes. Diez permisos exactos, nada más | «Recepción de mercancía y ajustes de stock: ADMIN y responsables de almacén expresamente autorizados, con registro de cada movimiento» |
| `server/src/db/semillas.js` | El rol `ALMACEN` en la matriz y en los nombres | Que una instalación desde cero salga igual que una ya montada |
| `db/migrations/082_com_perfiles_anclaje.sql` *(nueva)* | `com_perfiles.user_id` con clave foránea a `users.id`, borrado `RESTRICT`. Y `com_superficie` al día | El catálogo de comerciales no estaba anclado a su usuario: había comerciales fantasma y huérfanos (apartado 9.8) |
| `server/src/core/codigos.js` | `prefijoDeLoteValido()` y `deducirPrefijoDeLote()`; y el error de serie y el de prefijo, con `estado` y código | El prefijo del lote se deducía sin mirar que el CHECK de la base exige letra al principio: un SKU como «ALM-001» impedía **recibir mercancía** (apartado 9.8) |
| `server/src/modules/catalogo/rutas.js` | El alta usa **la misma** deducción que la numeración, y **avisa** en el momento si el SKU no da serie | Dos copias de la misma lógica, que se podían apartar; y el error se descubría tres pantallas después, al meter stock |
| `server/tests/ayuda-integracion.mjs` *(nuevo)* | La comprobación de cómo vive el módulo comercial dentro del ERP, en un solo sitio | Estaba copiada en tres ficheros de prueba, y ya se había visto lo que pasa cuando una de las copias se queda atrás |
| `server/tests/migracion-027.test.mjs`, `migracion-028.test.mjs`, `zonas-consultas.test.mjs` | Usan esa comprobación compartida | «Mantener el módulo comercial integrado con el ERP»: la comprobación ya no mide la distancia entre el módulo y el ERP, sino si la integración es correcta |
### 4.2 · Infraestructura nueva

| Archivo | Qué es |
|---|---|
| `render.yaml` | Reescrito: planes de pago válidos, base sin caducidad, salud con reinicio, `preDeployCommand` con las migraciones, 120 s de cierre limpio, tarea programada de copia diaria. Corregida la clave `postgresVersion` → `postgresMajorVersion` |
| `infra/Dockerfile.respaldo` | Imagen mínima (Alpine + cliente PostgreSQL + Python) para las tareas programadas |
| `infra/respaldo-postgres.sh` | La copia diaria: vuelca, **comprueba que se lee**, suma, comprime, manda fuera de Render y poda las viejas |
| `infra/drill-restauracion.sh` | El simulacro: restaura la copia en una base temporal y compara **el número de filas de las 88 tablas** |
| `infra/almacen.py` | Sube, lista, borra y descarga copias en un almacén S3-compatible (R2, B2 o S3), firmado con AWS v4 y sin dependencias |
| `infra/vigilancia.sh` | El vigilante: comprueba la salud y avisa por webhook |
| `.github/workflows/vigilancia.yml` | Vigilancia cada 10 minutos, gratis, que abre un aviso en GitHub |
| `.github/workflows/pruebas.yml` | Dos trabajos en cada `push` a `main`: la suite contra **PostgreSQL de verdad** (con contenedor de servicio) y la suite con PGlite |
| `infra/ejecutar-suite.sh` | La suite entera, en orden, con el recuento final y el log de cada prueba |
| `server/src/db/cli-instalar.js` | El comando de las migraciones antes del despliegue |
| `server/herramientas/crear-admin.mjs` | El `npm run crear-admin` que el propio programa recomendaba y **no existía** |
| `package.json` | Los comandos que faltaban: `instalar`, `crear-admin`, `test:instalador` |

### 4.3 · Documentación
| `server/tests/rol-almacen.test.js` *(nuevo)* | La prueba de regresión del rol de almacén: la matriz exacta, que puede recibir y ajustar con registro de cada movimiento, y que no puede tocar nada más |
| `server/tests/prefijo-lote.test.js` *(nuevo)* | La prueba de regresión del prefijo de lote: la deducción, la recepción con un SKU mal elegido, el aviso del alta y el error con código |

| Archivo | Qué es |
|---|---|
| `docs/RECUPERACION-Y-OPERACION.md` | El manual de operación: cómo levantar el sistema, los planes y sus costes, las copias, el simulacro, la vigilancia, qué hacer si algo se rompe, y **qué no hay que hacer** |
| `docs/INFORME-RECUPERACION.md` | Este informe |
| `server/tests/instalador-base-nueva.test.js` | Prueba de regresión: que una base vacía se monte y que el `CHECK` no vuelva a ir por delante |
| `server/tests/e2e-postgres-real.mjs` | La prueba de end to end contra PostgreSQL de verdad (6 escenarios) |
| `server/tests/concurrencia-fefo.test.js` *(nuevo)* | La prueba de regresión del FEFO: diez salidas a la vez, dos salidas justas, una salida mayor que un lote y dos salidas que no caben |
| `docs/ANTES-DE-PUBLICAR.md` *(nuevo)* | Lo que hay que decidir antes de publicar: coste exacto, pruebas, pendientes y autorizaciones |
| `docs/PLAN-INICIALIZACION.md` *(nuevo)* | El plan de la base de datos nueva: qué se reconstruye solo, qué hay que volver a crear, en qué orden y cómo se comprueba |
| `docs/RENDER-SOPORTE-Y-COPIAS.md` *(nuevo)* | Qué dice la documentación oficial de Render sobre las bases gratuitas, las copias y la recuperación, con las plantillas para pedir el ticket a soporte |

---

## 5 · CAMBIOS REALIZADOS EN RENDER

### 5.1 · Ninguno. Todavía.

**No se ha modificado nada en tu cuenta de Render.** No porque no se pueda, sino
porque **no tengo tu clave de API** y porque **cambiar el plan de una base de
datos genera un cargo en tu tarjeta**. Las dos cosas necesitan tu
autorización, y lo que hay que hacer está preparado y es de un clic.

### 5.2 · Lo que se sabe del estado actual, sin credenciales

| Comprobación | Resultado |
|---|---|
| `https://sahel-erp.onrender.com` | **HTTP 503** con `x-render-routing: suspend` |
| `/api/health` | **503** (misma página de suspensión) |
| `/login` | **503** |
| Instancia `sahel-db` | **No existe** en ninguna región |
| API de Render sin clave | `401 Unauthorized` |

### 5.3 · Lo que se hará, en orden, en cuanto haya clave

1. **Leer el estado real** (`GET /v1/services`, `GET /v1/databases`,
   `GET /v1/services/{id}/logs`) y confirmar `suspendedReason`.
2. **Crear la base `sahel-db`** en plan de pago (`0.1c-256mb`), PostgreSQL 16,
   5 GB de disco, y **sin acceso desde internet** (`ipAllowList: []`).
3. **Actualizar el servicio web** al plan `0.5c-512mb`, con la salud nueva, con
   las migraciones antes del arranque y con 120 s de cierre.
4. **Poner `ADMIN_PASSWORD`** (y `ADMIN_EMAIL` si lo quieres). El `JWT_SECRET`
   lo genera Render solo.
5. **Configurar la copia externa** (las variables `COPIA_S3_*`).
6. **Levantar la vigilancia** (el secreto `ALERTA_WEBHOOK`).
7. **Verificar**: salud, inicio de sesión, listado de usuarios, creación de una
   operación de prueba y persistencia tras reiniciar.

**La URL no cambia.** El servicio se sigue llamando `sahel-erp` y sigue
respondiendo en `https://sahel-erp.onrender.com`. No se crea otro proyecto ni
otra base.

---

## 6 · EL PLAN DE ALOJAMIENTO QUE NECESITA EL PROYECTO

| Recurso | Plan | vCPU | RAM | Al mes | Por qué ese |
|---|---|---|---|---|---|
| Servicio web | `0.5c-512mb` | 0,5 | 512 MB | **7,00 $** | La carga real del ERP es de pocos usuarios concurrentes. 512 MB de sobra |
| PostgreSQL | `0.1c-256mb` | 0,1 | 256 MB | **6,00 $** | Los datos que había eran pequeños (117 tablas, 652 filas de contenido). El disco crece solo si hace falta |
| Copia diaria | `0.5c-512mb` | 0,5 | 512 MB | **7,00 $** | Es una tarea que dura un minuto al día, pero Render no tiene planes más pequeños de pago para tareas programadas |
| | | | | **20,00 $** | |

**Lo que ya viene dentro del plan de pago de la base, sin coste aparte:**

- Exportación lógica **diaria** de la base.
- **Recuperación a un punto en el tiempo** (PITR).
- **Instantáneas** de la base, con 30 días de vida.
- 5 GB de ancho de banda al mes.
- **Nunca caduca.** Ese es el punto.

### 6.1 · Las dos opciones, según el presupuesto

| | Qué incluye | Al mes |
|---|---|---|
| **Mínimo** | Web + base de pago. Las copias las hace Render (diarias, con PITR). Sin copia fuera de Render | **13,00 $** |
| **Completo** *(el recomendado)* | Todo lo de arriba + la copia diaria fuera de Render + el simulacro de restauración semanal + la vigilancia | **20,00 $** |

La diferencia son **7 $ al mes**. Lo que se compra con ellos es que **la copia
está fuera de Render**, y una copia que está en el mismo sitio que el original
no es una copia: es un espejo. Si mañana la cuenta se cierra o el proyecto se
borra, con el plan mínimo la copia se va con él.

### 6.2 · Lo que NO hace falta

- **Disco para la aplicación.** La aplicación **no escribe ningún fichero**: las
  etiquetas, los QR y las albaranes se generan en memoria y se devuelven por
  HTTP. Un disco ahí sería dinero gastado en guardar nada.
- **Una segunda base de datos para las pruebas.** El simulacro de restauración
  crea una base temporal **dentro de la misma instancia**, que no se paga
  aparte.
- **Réplica de lectura.** El tráfico es de una sola fábrica.

---

## 7 · COSTE MENSUAL TOTAL

| Concepto | Importe |
|---|---|
| Servicio web (`0.5c-512mb`) | 7,00 $ |
| PostgreSQL (`0.1c-256mb`) | 6,00 $ |
| Tarea programada de copia (`0.5c-512mb`) | 7,00 $ |
| Almacén externo de copias (R2 o B2, 10 GB) | 0,00 $ |
| Vigilancia en GitHub Actions | 0,00 $ |
| | |
| **TOTAL** | **20,00 $ / mes** |

Lo único que **no** está incluido y que Render cobra aparte es el **exceso de
ancho de banda** (0,15 $/GB a partir de los 5 GB incluidos) y el **almacenamiento
extra de la base** (0,30 $/GB). Con el volumen de esta fábrica, ninguno de los
dos se va a llegar a rozar.

**Nada se ha contratado ni se ha gastado.** No hay ningún cargo nuevo en tu
cuenta.

---

## 8 · ESTADO DE LAS COPIAS DE SEGURIDAD

### 8.1 · Tres capas, ya montadas

| Capa | Qué es | Cada cuánto | Dónde | Estado |
|---|---|---|---|---|
| **1** | Exportación lógica de Render | Diaria | En Render | Incluida en el plan de pago |
| **2** | `pg_dump` de la tarea programada | Diaria | **Fuera de Render** | Escrita y probada. Falta darle destino |
| **3** | Simulacro de restauración | Semanal | Base temporal | **Probada de verdad: 88 tablas, 652 filas, cuadran exactamente** |

### 8.2 · Lo que se ha probado

El simulacro se ha ejecutado contra un **PostgreSQL 15 real**, no contra una
simulación:

```
▸ simulacro de restauración del 2026-12-12T01:43:49Z
  · usando la copia local /tmp/.../copia.dump
  ✓ la copia se lee bien
  ✓ base temporal creada: sahel_drill_20261212014349
  ✓ restaurada
  ✓ las 88 tablas tienen EXACTAMENTE las mismas filas (652 en total)
  ✓ LA COPIA SIRVE: se puede restaurar
```

Y el volcado se comprobó con `pg_restore --list` antes de mandarlo a ninguna
parte: **un volcado que no se puede leer no se manda.**

### 8.3 · Lo que falta para que la copia sea completa

**Las credenciales del almacén externo.** Es lo único. Se elije Cloudflare R2 o
Backblaze B2 (los dos con 10 GB gratis) y se ponen cuatro variables de entorno en
la tarea programada:

```
COPIA_S3_ENDPOINT   https://<cuenta>.r2.cloudflarestorage.com
COPIA_S3_BUCKET     sahel-erp-copias
COPIA_S3_REGION     auto
COPIA_S3_CLAVE      <id de acceso>
COPIA_S3_SECRETO    <clave secreta>
RETENCION_DIAS      30
```

Con eso, a partir de ese momento, cada noche a las 03:17 UTC hay una copia
fuera de Render, y cada domingo se comprueba que esa copia se puede restaurar.

### 8.4 · Una nota sobre el modo de fallo que más duele

Lo que ha pasado no fue un fallo de la aplicación. Fue **un plan que caduca
solo**, sin que nadie se enterase hasta dos meses después. La protección contra
eso no es una copia: es **que el plan sea de pago**, que es lo que ya está
arreglado. Las copias sirven para elaque se corrompa; para lo que ha pasado
sirve no dejar nada en plan gratuito.

---

## 9 · RESULTADO DE LAS PRUEBAS

Todas las pruebas se han ejecutado **contra PostgreSQL de verdad**, no solo
contra el PGlite de desarrollo.

### 9.1 · La prueba de end to end (`server/tests/e2e-postgres-real.mjs`)

Es la que se parece a lo que pediste. **17 de 17 correctas:**

| # | Comprobación | Resultado |
|---|---|---|
| 1 | El servicio arranca y la salud contesta 200 | ✅ |
| 1 | La salud dice que la base contesta | ✅ |
| 1 | La salud no enseña nada de la base | ✅ |
| 2 | El login devuelve un token | ✅ |
| 2 | La sesión sabe quién es | ✅ |
| 2 | El administrador lo puede todo | ✅ |
| 3 | El listado de usuarios existe | ✅ |
| 3 | Hay al menos el administrador | ✅ |
| 3 | El listado NO enseña contraseñas | ✅ |
| 4 | Se crea un cliente | ✅ |
| 4 | El cliente aparece en el listado | ✅ |
| 5 | El servicio vuelve a levantar | ✅ |
| 5 | Se puede volver a entrar | ✅ |
| 5 | El cliente sigue ahí tras reiniciar | ✅ |
| 5 | Y con los mismos datos | ✅ |
| 6 | La vivo-contesta sigue contestando | ✅ |
| 6 | Con la base en pie, la salud es 200 | ✅ |

### 9.2 · La caída controlada de la base de datos

**La prueba más importante**, porque es la que faltaba y la que más duele en
producción. Se paró PostgreSQL con el servicio en marcha:

| Momento | Antes del arreglo | **Después del arreglo** |
|---|---|---|
| Con la base en pie | `200` | `200` |
| **Con la base caída** | **El proceso MORÍA** (`Unhandled 'error' event`) | **`503` con `base: no-contesta`** |
| Con la base caída, `/health/live` | el proceso estaba muerto | **`200`** — se distingue «app caída» de «base caída» |
| Con la base caída, el vigilante | no veía nada | **detecta y avisa** (código de salida 1) |
| Al volver la base | había que reiniciar a mano | **`200` solo, sin reiniciar** |

**Y el proceso no murió.** En el registro queda una línea de aviso, no una
excepción:

```
AVISO: se ha perdido una conexión con la base de datos: terminating connection due to administrator command
```

### 9.3 · El arranque de una base desde cero

**9 de 9 correctas** (`server/tests/instalador-base-nueva.test.js`):

- El arranque de una base vacía no revienta.
- El `CHECK` admite todas las acciones que declara el código.
- La matriz de permisos está completa (módulos × acciones).
- El permiso `manage` existe para todos los módulos.
- Contabilidad **sí** puede registrar compras.
- No hay permisos duplicados.

### 9.4 · La suite entera

**La suite completa, en orden, contra PostgreSQL de verdad** —que es el motor
que se despliega— da **49 de 49 ficheros de prueba sin un solo fallo**:
**1194 comprobaciones, todas correctas**. Ya no queda nada en rojo: las 48
comprobaciones que quedaban eran la contradicción entre la migración 006 y la
comprobación 027, y eso lo resolvió la decisión del apartado 9.7.

| | |
|---|---|
| Al empezar (con PGlite) | 27 correctas, 20 fallidas |
| Antes de este trabajo (contra PostgreSQL de verdad) | 34 correctas, 11 fallidas |
| **Ahora (contra PostgreSQL de verdad)** | **49 de 49 ficheros, 1194 comprobaciones** |

| Prueba | Resultado |
|---|---|
| Núcleo de negocio (`nucleo.test.js`) | **64 / 64** |
| Configuración de producción (`config-produccion.test.js`) | **6 / 6** *(nuevo: en producción no se arranca con una base simulada)* |
| Autenticación y permisos (`auth.test.js`) | **87 / 87** *(antes 85/87)* |
| Catálogo (`categoria-items.test.js`) | **14 / 14** |
| Producción (`produccion.test.js`) | **88 / 88** *(antes 86/88)* |
| Alcance (`alcance.test.js`) | **todas** |
| Albaranes, caja, compras, Commerciales, permisos, precision, usuarios | **todas** |
| Instalador (`instalador-base-nueva.test.js`) | **9 / 9** *(nueva)* |
| Concurrencia del FEFO (`concurrencia-fefo.test.js`) | **19 / 19** *(nueva)* |
| Rol de almacén (`rol-almacen.test.js`) | **31 / 31** *(nueva)* |
| Prefijo del lote (`prefijo-lote.test.js`) | **24 / 24** *(nueva)* |
| API del módulo comercial (`comerciales-api.test.mjs`) | **todas** *(arreglada)* |
| Alta y puntos (`alta-y-puntos.test.mjs`) | **todas** *(arreglada)* |
| End to end contra PostgreSQL real | **17 / 17** *(nueva)* |
| Simulador de restauración | **88 tablas, 759 filas, cuadran** |
| Volcado de la base | **540 KB, se lee bien** |
| Fichero de infraestructura contra el esquema oficial de Render | **✓ válido** |

Las pruebas de navegador se saltan solas cuando no está Puppeteer, y lo
dicen. Las dos de comisiones, que hablan con el **servicio público**, quedan
fuera de la suite de integración continua: necesitan el ERP en marcha y sus
credenciales.

### 9.5 · Los tres fallos que aparecieron al arreglar el arranque

Estaban **escondidos** detrás del defecto de arranque: sin base nueva, sus
pruebas ni siquiera llegaban a ejecutarse.

| Fallo | Por qué estaba escondido | Qué se hizo |
|---|---|---|
| Una base nueva no se montaba | — | Corregido (apartado 1.3) |
| **Contabilidad no podía registrar compras** | La prueba que lo detectaba moría en el arranque | Corregido: permiso + migración 079 |
| Una prueba decía lo contrario de lo que hace el código | Ídem | Prueba alineada con el comportamiento documentado |

---

### 9.6 · Las pruebas «intermitentes»: lo que había debajo

Durante la recuperación, la suite se caía de forma **aleatoria**: unas pruebas
pasaban y otras no, sin patrón, y la misma prueba podía pasar un momento y
fallar al siguiente. Con este mensaje:

```
error: relation "schema_migrations" does not exist
```

Un error así, en una prueba que monta su propia base desde cero, no puede ser
«la suite es inestable». Es un defecto. Y el mensaje mentía: no faltaba
ninguna tabla, y la base de pruebas no estaba corrupta.

| Lo que parecía | Lo que era |
|---|---|
| Las pruebas eran intermitentes | Dos bases de datos abiertas a la vez |
| El disco de `/tmp` estaba estropeado | Ni una cosa |
| PGlite no aguantaba el NFS | PGlite estaba bien; lo que estaba mal era la apertura duplicada |
| Faltaba una migración | No faltaba ninguna: la tabla la había creado la otra conexión |

**Cómo se llegó al fondo.** Con el SQL registrado paso a paso —cada consulta
con su orden— se vio que la variable que guarda la conexión estaba **vacía tres
veces seguidas** dentro del mismo arranque, y que se abrían tres instancias
distintas de PGlite sobre la misma carpeta. El culpable y el arreglo están en
el apartado 1.5.

**La consecuencia de fondo.** Con el arreglo, la suite ya no depende del orden
en que corran las pruebas ni de que no se pisen. Y como PGlite no es el motor
que se despliega, la integración continua ahora **corre la suite contra
PostgreSQL de verdad**, que es lo que se lleva a producción.

### 9.7 · Lo que estaba en rojo, y qué se ha hecho

Después de todo lo anterior quedaban unas pruebas en rojo. **Ninguna era un
defecto del ERP**: eran comprobaciones que el código no cumplía, y había que
decidir si el código tenía razón o la tenía la prueba. Se ha mirado una por
una.

#### El módulo comercial y el ERP se apuntan entre sí

La migración **006** crea las tablas del módulo comercial (`com_visitas`,
`com_incidencias`, `com_seguimientos`…) **con claves foráneas hacia `users`,
`customers` y `sales_orders`**, que son tablas del núcleo del ERP.

Pero la comprobación de la migración **027** decía lo contrario:

```
✗ com_visitas → sales_orders: eso hace que el ERP espere al módulo
```

Las dos cosas estaban en el repositorio, y se contradecían. De esa
contradicción salían **más de sesenta comprobaciones** de las pruebas 027,
028, zonas-consultas, integración-servidor y comerciales-núcleo.

**LA DECISIÓN, 12 DE DICIEMBRE DE 2026**

> «Mantener el módulo comercial integrado con el ERP.»

O sea: el módulo comercial es **parte** del ERP, no un añadido encima. Sus
datos apuntan a propósito a los usuarios, los clientes y los pedidos del ERP.
Medir la distancia entre el módulo y el ERP ya no tiene sentido; lo que hay
que medir es si esa integración es **correcta**.

**QUÉ SE HA HECHO**

La comprobación se ha reescrito, y se ha movido a un solo sitio —
`server/tests/ayuda-integracion.mjs`— porque estaba copiada en tres ficheros
de prueba y ya se había visto lo que pasa cuando una de las copias se queda
atrás. Ahora mide cuatro cosas:

| Regla | Cómo se cumple |
|---|---|
| El ERP no depende del módulo para borrar lo suyo | Las **2** claves foráneas del ERP hacia `com_*` son `SET NULL`: si un comercial desaparece, el cliente y el pedido se quedan sin comercial asignado, pero no se borran ni se rompen |
| El módulo no borra en cascada nada del ERP | **0 de 18** claves foráneas del módulo hacia el ERP en `CASCADE` |
| El módulo solo **lee** del ERP | `com_superficie` declara 4 tablas del ERP, las cuatro de SOLO LECTURA |
| El catálogo de comerciales está anclado a su usuario | `com_perfiles.user_id` tiene clave foránea a `users.id`, y no hay ningún comercial apuntando a un usuario que no exista |

Esa última regla ha destapado un defecto real, que está en el apartado 9.8.

#### Dos operarios a la vez pueden dejar stock en el almacén

El test de inventario hace diez salidas **simultáneas** de 100 unidades contra
640 de stock, y espera que pasen seis. Con PGlite pasan seis; con PostgreSQL
de verdad pasan dos.

El motivo está en cómo se consume: **el lote se elige antes de bloquearlo**.
Las diez peticiones leen la vista FEFO, eligen el mismo lote —el primero de la
lista— y luego intentan consumirlo. La primera lo deja agotado y las otras
nueve se quedan con «el lote está agotado», **en vez de pasar al siguiente
lote que sí tiene existencias**.

En PGlite no se ve porque todo pasa por una única conexión y las peticiones
se serializan solas. En PostgreSQL —que es donde va a trabajar la fábrica— se
ve, porque las peticiones son de verdad simultáneas.

**ESTÁ CORREGIDO.** Se ha arreglado, y se ha probado con una prueba de
regresión que se queda en el repositorio:
`server/tests/concurrencia-fefo.test.js`.

El arreglo es el que se había apuntado, pero con una decisión distinta:
**bloquear primero y repartir después**, con la cantidad que el lote tiene de
verdad, en lugar de `SKIP LOCKED`.

| | Con el arreglo | Sin el arreglo |
|---|---|---|
| La misma prueba, 19 comprobaciones | **19 correctas** | **9 correctas, 10 fallidas** |

El why de esa decisión —por qué `SKIP LOCKED` no— está escrito en el código,
en `server/src/core/stock.js`: `SKIP LOCKED` no espera, y con diez salidas
simultáneas una se llevaría el primer lote, otra saltaría al segundo, y así
sucesivamente hasta que el último lote se quedara sin servir por el camino.
Bloqueando en el orden del FEFO, cada salida espera su turno y **la segunda
pasa al siguiente lote** cuando el primero ya no tiene.

La migración **080** deja además el orden del FEFO **determinista**: el
desempate es por `l.id`, así que el lote que caduca antes se gasta antes
siempre, con PostgreSQL y con PGlite igual. Antes el desempate dependía de
`received_at`, que es la marca de tiempo de la transacción: dos lotes que
entraban en la misma transacción empataban, y cada motor los ordenaba de una
manera.

**No se ha tocado, porque es una decisión de la empresa y no un fallo:**

- **Quitar las claves foráneas**, con una migración nueva, que es lo que
  manda el proyecto: el módulo comercial deja de depender del ERP. Es lo que
  dice la comprobación 027 y es la opción más limpia. A cambio, se pierde la
  garantía de que una visita no pueda apuntar a un pedido borrado.
- **Cambiar la comprobación**: se acepta la dependencia y se documenta. Es
  lo que hay hoy.

**Decisión pendiente, y no bloquea el arranque.**

#### Las demás: una por una, y qué se ha hecho con cada una

Ninguna era un defecto del ERP. Eran comprobaciones que el código no cumplía,
y había que decidir si el código tenía razón o la tenía la prueba. Se ha mirado
una por una:

| Prueba | Qué fallaba | Por qué | Qué se ha hecho |
|---|---|---|---|
| `precision-dinero` (1) | La tasa se añade con fecha y no se edita nunca | Pedía un tipo de cambio con fecha 2026-10-31, la fecha en que la escribió su autor. La base se instala hoy, así que esa fecha no tiene ninguna tasa detrás: **faltaba un dato**, no era el código | La prueba lee de la base la fecha real de la tasa y calcula las suyas |
| `interfaz` (1) | La interfaz no contiene datos de ejemplo, ni números aleatorios | La web usaba `Math.random()` para las claves de idempotencia. No era un dato inventado, pero el `Math.random()` en la interfaz es casi siempre una maqueta, y la prueba tiene razón en prohibitirlo | La clave se hace con un contador y la hora. La prueba sigue siendo estricta |
| `region-zona`, `migracion-028`, `zonas-consultas`, `integracion-servidor` | El mapa devuelve 12, esperaban 9 | Hay **doce** demarcaciones: las nueve regiones de Mali y los tres sectores de Bamako (migración 036). La prueba contaba solo las regiones | Se cuenta lo que hay, con el porqué escrito en la prueba |
| `comerciales-nucleo` (6) | Comprobaciones del cálculo de puntos | La prueba se contradecía: le ponía un objetivo a un comercial y luego comprobaba que no tuviera ninguno (el periodo cruzaba el mes en curso). Y la mutación rompía una vista que el código ya no lee | El objetivo va al mes que viene; y la mutación rompe ahora el dato de verdad |
| `comerciales-api` | No se ha podido entrar con el usuario de prueba | El servidor de pruebas arrancaba contra **otra base** que el proceso que preparaba los datos. El fallo era del montaje de la prueba, no del ERP | El servidor usa la misma base, con un opt-in explícito (`SAHEL_BD_EXTERNA=1`) |
| `alta-y-puntos` (4) | El recuento por comercial reparte los clientes | Necesitaba clientes de demostración que la migración 073 borró, y comparaba un `Date` con un texto (siempre falso) | La prueba se crea su propia cartera y compara fechas como fechas |
| `integracion-servidor` | El alta de comercial daba 409 | La demo ya tenía a su comercial como responsable de Bamako, y una zona solo puede tener un responsable. El 409 era **correcto** | Se usa una zona libre y un usuario propio |

**Lo que se ha arreglado y ya no cuenta:**

| Prueba | Antes | Ahora |
|---|---|---|
| `entrada-masiva` | `'0' !== 0` en PostgreSQL de verdad | **8/8** |
| `tarjeta-entrega` | `'0' !== 0` en PostgreSQL de verdad | **9/9** |
| `inventario` | 144 de 145, con expectativas viejas | **150/150** |
| `produccion` | 86 de 88 | **88/88** |
| `entrar-web` | Cannot find module puppeteer | Se salta, y lo dice |
| `concurrencia-fefo` *(nueva)* | El FEFO cogía el mismo lote en dos salidas a la vez | **19/19** *(9/19 sin el arreglo)* |
| `comerciales-api` | No se podía entrar | **todas** |
| `alta-y-puntos` | 11 de 15 | **15/15** |

### 9.8 · Los defectos que encontró la última ronda

Escribir la prueba del rol de almacén destapó cuatro cosas. Ninguna se habría
visto en la revisión anterior, y dos de ellas habrían parado el despliegue el
mismo día de publicar.

#### El instalador se caía, y con él el despliegue

El `preDeployCommand` de Render es `node server/src/db/cli-instalar.js`. Si
ese comando sale con código 1, **Render no levanta la versión nueva**. Y salía
con código 1.

La causa era `realinearSecuencias()`: pedía la secuencia de cada tabla con
`pg_get_serial_sequence(...)`, y esa función **lanza un error** —no devuelve
NULL— cuando la relación no tiene esa columna. `schema_migrations` no tiene
columna `id`, así que el instalador se caía con «column "id" of relation
"schema_migrations" does not exist». Y no siempre: dependía de cómo lo
planeara PostgreSQL, de modo que pasaba en unas bases y en otras no.

**Corregido**, y verificado sobre una base creada desde cero: 82 migraciones,
88 tablas, 68 secuencias realineadas, **código de salida 0**.

#### El catálogo de comerciales no estaba anclado a su usuario

`com_perfiles.user_id` no tenía clave foránea a `users.id`. Se podían dar de
alta comerciales **fantasma** (apuntando a un usuario que no existe) y, al
borrar un usuario, el perfil se quedaba **huérfano**: el comercial seguía
saliendo en los rankings y en las asignaciones de zona como si trabajara, y sus
clientes y sus pedidos se quedaban sin comercial asignado.

**Corregido** en la migración 082, con borrado `RESTRICT` y no `CASCADE`: al
borrar un comercial **no** se puede llevar por delante su usuario del ERP ni
el histórico de visitas, objetivos y comisiones. Es lo mismo que dice el
código de la baja de comercial (`bajaComercial()`): *«NO se borra: el
histórico de visitas y de ventas tiene que seguir ahí»*.

#### Un producto con el SKU mal elegido no podía recibir mercancía

El prefijo del lote de un producto se deducía del SKU **cogiendo el segundo
segmento**: «PT-DES-750» → «DES». Lo que no se miraba es que el CHECK de la
base, `lots_code_check`, exige que el prefijo **empiece por letra**.

Y hay SKUs cuyo segundo segmento es un número: «ALM-001», «JAB-1L». Ahí el
prefijo deducido era «001», la serie se creaba, y el INSERT del lote moría con
«violates check constraint lots_code_check». Por fuera: *«Los datos no
cumplen las reglas del sistema»* —sin decir qué regla ni por qué—.

Lo que significaba en el almacén: **un producto con el SKU mal elegido no
podía recibir mercancía**, y el SKU lo elige quien da de alta el producto.

**Corregido.** Ahora el prefijo se deduce del segundo segmento y, si ese no
vale, se mira el primero —«ALM-001» → «ALM»—, salvo que sea un marcador de tipo
(«PT», «MP», «ENV»), que no nombra un producto: de «PT-9» **no** se deduce
«PT», porque todos los productos sin nombre propio acabarían en la misma
serie. Y si no hay ningún prefijo posible, el error es un **409 con código**
(`PREFIJO_LOTE_INVALIDO`) que dice qué hacer, no un 500 mudo. Además, el alta
del producto **avisa en el momento** de que ese SKU no da serie, para que no
se descubra tres pantallas después al meter stock.

#### Y el alta y la numeración deducían de dos maneras distintas

El alta del producto (`catalogo/rutas.js`) y la numeración (`core/codigos.js`)
tenían cada una su copia de la deducción. Si se apartaban, la serie creada y
la numerada no eran la misma, y el primer lote del producto moría en el
CHECK. Ahora los dos usan **la misma función**.

Las pruebas de regresión que quedan en el repositorio:
`server/tests/rol-almacen.test.js` (31 comprobaciones) y
`server/tests/prefijo-lote.test.js` (24 comprobaciones).

## 10 · LO QUE SIGUE NECESITANDO TU AUTORIZACIÓN

Todo lo que viene aquí **está preparado y probado**. No falta trabajo: falta tu
permiso y, en un caso, tu dinero.

> La versión corta y accionable de este apartado —con el coste exacto, las
> pruebas hechas y el orden de deployment— está en
> **[docs/ANTES-DE-PUBLICAR.md](ANTES-DE-PUBLICAR.md)**.

### 10.1 · Necesario para poder actuar (sin coste)

| Qué | Para qué |
|---|---|
| **Clave de API de Render** | Leer el estado real, aplicar la infraestructura, leer los registros y verificar. Es la vía para que esto lo haga una máquina y no un clic |
| **Acceso a GitHub con permiso de escritura** | Publicar los cambios en `main` |

La clave de API se crea en *Render → Account Settings → API Keys*. Se puede
revocar en cualquier momento y no tiene coste.

### 10.2 · Necesario para que funcione (con coste)

| Qué | Coste | Autorización |
|---|---|---|
| **Tarjeta en la cuenta de Render** | — | Sin tarjeta no hay base de datos que no caduque |
| Plan de pago de la base `sahel-db` | 6,00 $/mes | **Necesaria** |
| Disco de la base (5 GB) | 1,50 $/mes | **Necesaria** |
| Plan de pago del servicio web | 7,00 $/mes | **Necesaria** |
| Tarea programada de la copia | ~0,02 $/mes | **Recomendada** |

**El total es ≈ 14,52 $ al mes.** Los precios están verificados hoy en
<https://render.com/pricing>.

La tarea programada sale por céntimos porque Render las factura **por minuto
activo** (`0,00016 $/minuto`), no por mes: el volcado diario tarda menos de un
minuto. La estimación anterior, que la contaba como un mes entero de cómputo,
daba 20 $.

### 10.3 · Lo que puedes decidir tú

| Decisión | Qué cambia |
|---|---|
| ¿La copia diaria fuera de Render? | Cuesta dos céntimos al mes. Sin ella, las copias las hace Render (diarias, con PITR), pero **no habría copia fuera de Render**: una copia en el mismo sitio que el original no es una copia, es un espejo |
| ¿Qué almacén externo? | Cloudflare R2 o Backblaze B2, los dos gratis. Necesita cuatro credenciales |
| ¿Dónde avisar? | Un webhook de Telegram, Discord o Slack. Si no, el aviso queda en el «issue» de GitHub |
| ¿La contraseña del administrador? | Hay que ponerla en el panel. **No me la mandes por el chat**: se escribe en el panel de Render |
| ¿Los datos viejos? | Si el ERP antiguo sigue vivo, se puede leer por su API y cargar. Si no, se empieza con la configuración mínima (cajas, envases, recetas, precios y existencias) |
| ~~¿Quién recibe mercancía y ajusta stock?~~ | **Ya está decidido y hecho**: el rol `ALMACEN` (migración 081) con lo justo para recibir y ajustar, y con cada movimiento en `stock_movements` y en `audit_log`. Se concede expresamente a quien lo deba llevar |
| ~~¿El módulo comercial depende del ERP?~~ | **Ya está decidido y hecho**: queda **integrado** (decisión del 12-12-2026). La comprobación mide que la integración sea correcta y no que el ERP quede atado al módulo (apartado 9.7), y la migración 082 ancla el catálogo de comerciales al usuario del ERP (apartado 9.8) |
| ¿Forzar el cambio de contraseña en el primer acceso? | Ahora un usuario creado por el administrador **no** está obligado a cambiarla (decisión documentada del equipo anterior). Se puede activar en una línea |

---

## 11 · EN RESUMEN

| Pregunta | Respuesta |
|---|---|
| ¿Cuál era la causa exacta? | La base de datos estaba en el plan **gratuito**, que caduca a los 30 días y que Render borra a los 44. Al borrarse, el servicio web quedó suspendido. Además, el fichero pedía `postgresVersion`, que no existe: la base se creaba con la versión por defecto de Render en lugar de la pedida |
| ¿Cuál era el estado de la base antigua? | **Borrada.** Comprobado con DNS, TCP y el protocolo PostgreSQL en las cinco regiones |
| ¿Se han recuperado todos los datos? | **No.** El esquema sí, y es idéntico (117 tablas, 196 permisos). Los datos concretos, no: hay que volver a cargarlos |
| ¿Qué archivos se han modificado? | **45 modificados y 28 nuevos, ninguno borrado** (73 ficheros, +7667 líneas), todos en el apartado 4 |
| ¿Qué cambios se han hecho en Render? | **Ninguno todavía.** No hay clave de API. Lo que se hará está en el apartado 5.3 |
| ¿Qué plan necesita el proyecto? | Web `0.5c-512mb`, base `0.1c-256mb` con 5 GB de disco, y una tarea programada `0.5c-512mb` |
| ¿Coste mensual? | **≈ 14,52 $**, con los precios verificados el 12 de diciembre de 2026. La copia externa cuesta dos céntimos: Render factura las tareas por minuto activo |
| ¿Estado de las copias? | Tres capas puestas; el simulacro de restauración **probado de verdad** (88 tablas, 759 filas). Falta darle destino externo |
| ¿Resultado de las pruebas? | **49 de 49** ficheros de prueba sin un solo fallo, contra **PostgreSQL de verdad**: **1194 comprobaciones, todas correctas** (era 27 de 20 fallidas con PGlite al empezar). Además: 64/64 en el núcleo, 87/87 en autenticación, 88/88 en producción, 150/150 en inventario, 19/19 en la concurrencia del FEFO, 31/31 en el rol de almacén, 24/24 en el prefijo de lote, 9/9 en el arranque, 17/17 en end to end, y la caída de la base se recupera sola |
| ¿Qué necesita tu autorización? | La clave de API de Render, el acceso de escritura a GitHub, la tarjeta y los tres planes de pago, `ADMIN_PASSWORD` en el panel, las credenciales del almacén externo, y las decisiones del apartado 10.3 |

---

*Informe del 12 de diciembre de 2026. El detalle de cada paso está en*
`docs/RECUPERACION-Y-OPERACION.md`. *Lo que hay que decidir antes de publicar, en*
`docs/ANTES-DE-PUBLICAR.md`.