# ═══════════════════════════════════════════════════════════════════════════
# PLAN DE INICIALIZACIÓN DE LA BASE DE DATOS · SAHEL ERP
# ═══════════════════════════════════════════════════════════════════════════
#
# QUÉ ES ESTE DOCUMENTO
#
# La base de datos de producción se borró (caducidad del plan gratuito de
# Render). El ESQUEMA se reconstruye solo: las migraciones son código, y el
# código está entero. Lo que no se puede reconstruir es el CONTENIDO: los
# clientes, los productos, las recetas, el stock, los precios y el historial.
#
# Este documento es el plan exacto de lo que hay que volver a crear, en qué
# orden, quién lo tiene que aportar y cómo se comprueba que está bien.
#
# Está escrito a partir del código, no de memoria: cada comando, cada nombre
# de tabla y cada cifra de este texto sale de leer el repositorio.
#
# ── QUÉ NO ES ESTE DOCUMENTO ────────────────────────────────────────────────
#
# No es un manual de uso del ERP (eso está en docs/CIRCUITO.md y en
# docs/ALCANCE.md) ni un plan de despliegue (eso está en
# docs/RECUPERACION-Y-OPERACION.md y en render.yaml). Es la lista de la
# paperwork: qué tiene que entregar la fábrica, en qué orden se mete, y qué
# se rompe si se hace en otro orden.

---

## 0 · RESUMEN

### 0.1 · QUÉ SOBREVIVE

Todo lo que no es de la empresa. La instalación nueva lo crea sola, sin que
nadie tenga que aportarlo:

| Elemento | Cuántos | De dónde sale |
|---|---:|---|
| Migraciones | 80 ficheros | `db/migrations/*.sql` |
| Tablas vivas | 88 | Las 91 que se crean, menos 3 que borran las migraciones 035 y 046 |
| Roles | 7 | 6 de la semilla + `JEFE_COMERCIAL`, que crea la migración 037 |
| Permisos | 196 = 28 módulos × 7 acciones | `server/src/security/permisos.js` |
| Unidades de medida | 9 | Semilla (`sembrarUnidades`) |
| Monedas | 2 (XOF base, EUR) | Semilla + migración 021 |
| Tipos de cambio | 1 (EUR→XOF) | Migración 021 |
| Categorías de artículo | 8 | Semilla (`sembrarCategorias`) |
| Categorías de gasto | 7 | Semilla (`sembrarGastos`) |
| Zonas `zones` (reparto) | 11 (8 regiones + 3 sectores) | Semilla (`sembrarZonas`) |
| Zonas `com_zonas` (gestión comercial) | 12 (9 regiones de Mali + 3 sectores de Bamako) | Migraciones 028, 034_5 y 036 |
| Idiomas | 8 | Migración 027 |
| Reglas de puntos | 4 | Migración 027 |
| Ranking | 1 (`general`) | Migración 052 |
| Series de numeración | 9 | Migración 056 |
| Métodos de pago | 4 | Migración 023 |
| Parámetros de configuración (`app_config`) | 18 | Semilla (12) + 056 (4) + 050 (2) |
| Administrador inicial | 1 | Semilla (`sembrarComercialInicial`) |

**Los 8 roles**, con su código exacto

| Código | Nombre | Qué puede hacer (resumen de la matriz) |
|---|---|---|
| `ADMIN` | Administrador | Todo, sin excepción: la comprobación de permisos lo salta (`permisos.js`) |
| `JEFE_COMERCIAL` | Jefe comercial | Gestión comercial completa (comerciales, zonas, objetivos, puntos, alertas) + lectura de pedidos, ventas, inventario y productos. Sin usuarios, sin caja, sin producción |
| `PRODUCTION` | Producción | Materias primas, envases, productos, recetas, lotes, producción, inventario, panel, trazabilidad, informes. **Crear** producción y atender alertas |
| `ACCOUNTING` | Contabilidad | Ventas, pedidos, compras, proveedores, gastos, informes, inventario, clientes. **Crear/registrar compras** y **aprobar** pedidos y gastos |
| `COMMERCIAL` | Comercial | Ver clientes, pedidos, ventas, comerciales, zonas, productos, panel, historial y alertas. Crear y editar clientes. Exportar tarifa. **No** crea comerciales ni zonas ni puntos |
| `DELIVERY` | Entregas / Reparto | Registrar la entrega. Ver clientes, pedidos y lotes. Nada más |
| `CAJAJERO` | Caja | Cobros y conciliación. Ver clientes, pedidos, lotes, gastos e informes. **No** crea pedidos ni gastos |
| `ALMACEN` | Almacén | **Recibe mercancía y ajusta existencias.** Ver existencias, lotes, catálogo, panel, alertas e historial. Registrar recepciones y hacer ajustes. Ni compras, ni producción, ni ventas, ni caja, ni reparto, ni usuarios. Creado en la migración **081**; hay que **darle el rol** a quien lo lleve |

**El detalle de los 196 permisos**: 28 módulos declarados en `MODULOS`
(`dashboard`, `raw_materials`, `packaging`, `products`, `recipes`, `lots`,
`production`, `inventory`, `orders`, `customers`, `deliveries`,
`commercial`, `sales`, `purchases`, `suppliers`, `expenses`,
`traceability`, `recalls`, `history`, `alerts`, `cash`, `users`,
`permissions`, `reports`, `zones`, `settings`, `rankings`,
`commissions`) × 7 acciones (`view`, `create`, `edit`, `delete`,
`approve`, `export`, `manage`).

> La matriz por rol la escribe la semilla (`MATRIZ` en `semillas.js`) y la
> migración 037 la ajusta. `JEFE_COMERCIAL` se crea en la 037, que corre en la
> **segunda** pasada de migraciones; su matriz de permisos también está en la
> 037. Es coherente: la 037 lo crea y lo viste.

### 0.2 · QUÉ NO SOBREVIVE

Todo lo que es de la empresa. Estas son las tablas que hay que volver a
llenar:

| Grupo | Tablas |
|---|---|
| Personas de la empresa | `users`, `user_roles`, `sessions` |
| Catálogo | `items`, `item_presentations`, `item_packs`, `item_label_faces` (las unidades y las 8 categorías base ya están) |
| Proveedores y clientes | `suppliers`, `customers`, `customer_stats`, `leads` |
| Recetas y producción | `recipes`, `recipe_lines`, `productions`, `production_materials` |
| Existencias | `lots`, `stock_movements`, `order_reservations`, `stock_movement_keys` |
| Compras | `purchase_orders`, `purchase_lines` |
| Ventas | `sales_orders`, `sales_order_lines`, `sale_formats` |
| Entregas y repartos | `deliveries`, `delivery_lines`, `delivery_signatures`, `sales_routes`, `route_notes` |
| Cobros y caja | `payments`, `payment_handoffs`, `cash_sessions`, `cash_movements`, `cash_withdrawals`, `cash_handoffs` |
| Gastos | `expenses` (las 7 categorías base están) |
| Comercial | `com_perfiles`, `com_comercial_zonas`, `com_objetivos`, `com_objetivos_zona`, `com_visitas`, `com_puntos`, `com_incidencias`, `com_seguimientos` |
| Comisiones | `com_comisiones`, `com_comision_porcentajes`, `com_comision_pagos`, `com_comision_auditoria` |
| Trazabilidad | `recalls`, `recall_affected_customers`, `lot_etiquetas` |
| Operación | `audit_log`, `login_attempts`, `alerts`, `incidents`, `idempotencia`, `cambios` |

**Lo que NO falta y no hay que volver a traer**: el esquema, las vistas
(`v_fefo_candidates`, `v_trace_forward`, `v_trace_backward`, `v_deuda_repartidor`…),
los disparadores, las funciones (`fn_siguiente_serie`, `com_hechos`…), los
roles, los permisos, las unidades, las monedas, la geografía de Mali, las
series de numeración, las reglas de puntos y los métodos de pago.

---

## PASO 0 — QUÉ SE NECESITA ANTES DE TOCAR NADA

Esta es la parte que depende del cliente. Sin esta lista, la base se monta
—que es rápido— pero luego no se puede ni vender.

### 0.1 · Checklist de datos que hay que tener a mano

| # | Dato | En qué formato | Para qué lo necesita el sistema |
|---|---|---|---|
| 1 | **Usuarios de la empresa** | Nombre de usuario, nombre completo, correo, rol de los 7 | `users` + `user_roles`. Sin usuario no hay sesión ni permisos |
| 2 | **Contraseñas iniciales** | Una por usuario, o solo la del administrador | `password_hash`. Se crean con `must_change_password` y hay que cambiarlas al entrar |
| 3 | **Datos de la empresa** | Razón social, CIF/NIF, domicilio, teléfono, email, IVA, forma de pago por defecto | `app_config` (`empresa.*`). Se imprimen en albaranes, tarjetas e informes |
| 4 | **Catálogo de productos terminados** | Nombre, formato (750 ml, 1 L…), presentación, **precio de venta**, coste, IVA, si lleva caducidad y de cuántos días, stock mínimo | `items` (`FINISHED_GOOD`) + `sale_formats` + `item_presentations` |
| 5 | **Catálogo de materias primas** | Nombre, unidad, proveedor habitual, coste, si lleva caducidad | `items` (`RAW_MATERIAL`) |
| 6 | **Catálogo de envases y embalajes** | Nombre, formato (botella, tapón, caja), unidades por caja | `items` (`PACKAGING`) + `item_packs` |
| 7 | **Recetas** | Producto destino, **cantidad que produce una ejecución** y su unidad, y por cada línea: componente, cantidad necesaria, tolerancia (%), si es crítico | `recipes` + `recipe_lines`. Sin receta no hay producción ni coste |
| 8 | **Existencias iniciales** | Por artículo y **por lote**: cantidad, fecha de caducidad, lote del proveedor, número de albarán, coste unitario, fecha de entrada | `lots` + `stock_movements`. Es lo único que se puede meter por la puerta de entradas |
| 9 | **Proveedores** | Código o nombre, contacto, teléfono, NIF, país, dirección, plazo de pago en días | `suppliers`. Sin proveedor no hay compra ni entrada con trazabilidad |
| 10 | **Clientes** | Nombre o empresa, teléfono, dirección, zona, comercial asignado, plazo de pago, límite de crédito | `customers`. Sin cliente no hay pedido ni cobro |
| 11 | **Tipo de cambio EUR→XOF** | La tasa del día y la fecha desde la que vale | `exchange_rates`. Si no hay tasa para la fecha, **el documento no sale** |
| 12 | **Asignación de zonas** | Qué comercial cubre qué zona, cuál es la principal y con qué porcentaje | `com_comercial_zonas`. Sin esto el comercial no ve clientes en el mapa ni el ranking |
| 13 | **Objetivos comerciales** | Por comercial y por zona, por periodo: importe, unidades, pedidos y visitas | `com_objetivos` y `com_objetivos_zona`. Sin objetivo, ningún comercial entra en el ranking |
| 14 | **Reglas de comisiones y puntos** | Porcentaje por comercial o por regla, y a qué se aplica | `com_comision_porcentajes`. Las 4 reglas de puntos base ya vienen |
| 15 | **Dinero inicial de caja** | Cuánto hay en la caja al abrir el primer día, y en qué moneda | `cash_sessions` (`fondo`) |
| 16 | **Formatos de venta (cajas)** | «Caja de 12», «Pack de 6», cuántas unidades base lleva cada una y su precio | `sale_formats`. Sin esto no se puede pedir en cajas |

### 0.2 · Política de contraseñas (la del código, no la que alguien imagine)

En `server/src/security/passwords.js` y en `auth/servicio.js`:

- Mínimo **8 caracteres**.
- Al menos **una letra** y **un número**.
- **No puede contener el nombre de usuario**.
- Al crearse, la cuenta queda con `must_change_password = TRUE`: el sistema
  obliga a cambiarla en el primer acceso.
- **5 intentos fallidos bloquean la cuenta 15 minutos**
  (`MAX_FAILED_ATTEMPTS` y `LOCK_MINUTES`, ambos configurables).

> La cuenta que crea el instalador (`admin`) sale con `must_change_password`
> activado. La que se crea desde la pantalla de Usuarios
> (`POST /api/users`) sale con la contraseña ya definitiva (`must_change_password
> = FALSE`): el Admin la elige y la entrega.

### 0.3 · Cómo se entrega

En el mejor de los casos, un **CSV por tabla**, con la cabecera siendo el
nombre de las columnas. La propia aplicación tiene un importador de clientes
(`066_archivo_clientes.sql` y la migración 065 de sincronización), pero para
el resto de tablas no hay importador: la carga es por pantalla o por
`INSERT` controlado. Un `pg_dump --data-only` del ERP antiguo, si todavía
existe, es la mejor fuente: ver `docs/RECUPERACION-Y-OPERACION.md`, apartado 5.

---

## PASO 1 — RECONSTRUIR EL ESQUELETO

### 1.1 · Variables de entorno

| Variable | ¿Obligatoria? | Valor | Por qué |
|---|---|---|---|
| `DATABASE_URL` | Sí, en producción | `postgresql://…` de la base de Render | Sin ella la aplicación usa PGlite local, que **no** es lo que se despliega |
| `DATABASE_SSL` | Recomendada | `true` | La base de Render va cifrada |
| `JWT_SECRET` | **Sí** | 32 caracteres o más, generados | `config/index.js` **aborta el arranque** si falta o es corta. Nunca se escribe a mano en el repositorio |
| `NODE_ENV` | No | `production` | Modo de ejecución |
| `ADMIN_PASSWORD` | Solo si se quiere que el instalador cree el admin | Contraseña del primer administrador | Sin ella, la aplicación **no crea ninguna cuenta**, a propósito |
| `ADMIN_EMAIL` | No | Correo del administrador | Opcional |
| `ADMIN_NAME` | No | Nombre real del administrador | Opcional; por defecto «Administrador» |
| `PGLITE_DIR` | Solo en local | Ruta del directorio de PGlite | Sin `DATABASE_URL`, la base local |

Generar un `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 1.2 · Orden de comandos

#### Paso 1.a — Instalar la base (migraciones + semilla + secuencias)

```bash
# En Render: esto ya está configurado como preDeployCommand.
node server/src/db/cli-instalar.js

# Equivalente:
npm run instalar
```

Qué hace, exactamente (`server/src/db/instalar.js`):

1. **1ª pasada de migraciones**: aplica todo lo anterior a la 035.
2. `asegurarAccionesPermiso()`: amplía el CHECK de `permissions.action` para
   que admita las 7 acciones (incluida `manage`). Sin esto, una base nueva
   **no se monta**: es el fallo que paraba el despliegue.
3. **La semilla**, en medio: roles, permisos, unidades, monedas, empresa,
   zonas, categorías, gastos — y el comercial de arranque.
4. **2ª pasada**: la 035 y todo lo que viene detrás.
5. `realinearSecuencias()`: pone todos los contadores `SERIAL` en
   «máximo real + 1». Una secuencia desfasada hace que el primer alta de cada
   tabla reviente con un 409 «Ya existe un registro con esos datos» que no
   dice la verdad.

> **La 035 es un guardián.** Comprueba que quedan ≥12 zonas, exactamente 9
> regiones y **al menos un comercial**. Por eso la semilla va en medio y no al
> final: el comercial lo crea la semilla, y sin él la instalación se para.

> **Aviso importante**: `npm run migrate` (`cli-migrate.js`) **no** sirve
> para montar una base vacía. Llama a `migrar()` sin la semilla, la 035 se
> encuentra sin comerciales y aborta con «No queda ningun comercial». Para
> una base nueva, siempre `npm run instalar`.

#### Paso 1.b — Crear el administrador

El instalador ya lo crea **si `ADMIN_PASSWORD` estaba en el entorno cuando
se ejecutó**. Si no estaba, hay que crearlo a mano:

```bash
ADMIN_PASSWORD='una contraseña de 8+ con letras y números' \
ADMIN_EMAIL='jefe@fabrica.ml' \
ADMIN_NAME='Nombre del jefe' \
npm run crear-admin
```

Variables que entiende (`server/herramientas/crear-admin.mjs`):
`ADMIN_PASSWORD` (obligatoria), `ADMIN_EMAIL`, `ADMIN_NAME`,
`ADMIN_USER` (por defecto `admin`). En local con PGlite:
`PGLITE_DIR=./.pgdata npm run crear-admin`.

> **Si el instalador corrió SIN `ADMIN_PASSWORD`**, en la base queda la cuenta
> `arranque`: rol `ADMIN`, contraseña aleatoria de 24 bytes que no se guarda
> en ninguna parte. Es inaccesible, pero es una cuenta de administrador
> dormida. Se desactiva desde Usuarios (o se deja así, que es lo mismo).

#### Paso 1.c — Levantar la aplicación

```bash
npm start
```

El arranque (`server/src/index.js`) vuelve a llamar al instalador —es
idempotente, no duplica nada—, realinea las secuencias, vuelve a sembrar y, si
no hay ningún usuario y `ADMIN_PASSWORD` está puesto, crea el administrador.
**Se puede llegar al mismo estado arrancando la aplicación**, pero es
preferible hacer el paso 1.a a mano: así se ve el registro de migraciones que
se aplicaron.

### 1.3 · Qué comprobar después

| Comprobación | Cómo | Lo que tiene que salir |
|---|---|---|
| La base responde | `curl -s …/api/health` | `{"ok":true, …, "base":"ok"}` |
| Permisos | `SELECT count(*) FROM permissions;` | **196** |
| Roles | `SELECT code, name FROM roles ORDER BY code;` | 7 filas: ACCOUNTING, ADMIN, CAJAJERO, COMMERCIAL, DELIVERY, JEFE_COMERCIAL, PRODUCTION |
| Unidades | `SELECT count(*) FROM units;` | 9 |
| Monedas | `SELECT code, is_base FROM currencies;` | 2, con XOF como base |
| Tipo de cambio | `SELECT from_code, to_code, rate FROM exchange_rates;` | 1 fila: EUR→XOF, 655,957 |
| Zonas de reparto | `SELECT count(*) FROM zones;` | 11 |
| Zonas comerciales | `SELECT count(*) FROM com_zonas WHERE nivel='REGION';` | 9 |
| Categorías | `SELECT count(*) FROM item_categories;` / `expense_categories` | 8 / 7 |
| Series | `SELECT codigo, clase, prefijo FROM config_series ORDER BY codigo;` | 9 series |
| Administrador | `SELECT username, must_change_password FROM users;` | `admin`, con `must_change_password = TRUE` |
| Entra | `POST /api/auth/login` con `admin` | Token y `roles: ["ADMIN"]` |
| Permisos efectivos | `GET /api/auth/me` | Los 196 permisos como `módulo:acción` |

---

## PASO 2 — DATOS DE CONFIGURACIÓN

Este paso es el que decide si el ERP sirve para algo. El orden importa: lo que
se puede señalar a otros datos va antes.

### 2.1 · Orden recomendado

| # | Qué | Por qué antes que lo siguiente |
|---|---|---|
| 1 | **Datos de la empresa** (`PUT /api/config/empresa`) | El IVA, la moneda y el símbolo salen de aquí en albaranes, tarjetas e informes. La semilla deja valores de ejemplo (`SAHEL`, `ML12345678`, dirección de la Avenida de la Liberté) que hay que sustituir |
| 2 | **Ejercicio en curso** (`PUT /api/config/numeracion/anio`) | Decide el año que va en los códigos de lote y de documento. La semilla lo pone al año de instalación |
| 3 | **Unidades** | Revisar las 9 que vienen: `ML`, `L`, `M3`, `G`, `KG`, `T`, `UD`, `DOC`, `PAL`. Si la fábrica usa otras (bidón de 20 L, quintal), **no hay endpoint de alta de unidades**: hay que darlas de alta por script |
| 4 | **Categorías de artículo** | Las 8 que vienen (3 de materia prima, 3 de envase, 2 de producto) cubren lo habitual. Tampoco hay endpoint de alta: `GET /api/item-categories` es de solo lectura |
| 5 | **Series de numeración** (`POST /api/config/series`) | Ver 2.2 |
| 6 | **Artículos** (`POST /api/items`) | Materias primas y envases primero; productos terminados después |
| 7 | **Proveedores** (`POST /api/suppliers`) | Los necesita el catálogo de compras y las entradas |
| 8 | **Precios y formatos de venta** | Van en la ficha del artículo y en `sale_formats` |
| 9 | **Tipo de cambio** | Solo hace falta si se compra o se vende en euros |
| 10 | **Recetas** (`POST /api/recipes`) | Necesitan los artículos de arriba |

### 2.2 · Series de numeración

La instalación deja **9 series** ya creadas:

| Código | Clase | Prefijo | Dígitos | Con año | Para qué |
|---|---|---|---:|---|---|
| `DES` | PRODUCTO | DES | 6 | Sí | Desinfectante 750 ml |
| `LAV` | PRODUCTO | LAV | 6 | Sí | Lavavajillas 500 ml |
| `LIM` | PRODUCTO | LIM | 6 | Sí | Limpiador multiusos 1 L |
| `MP` | MATERIA_PRIMA | MP | 5 | No | Materia prima |
| `ENV` | ENVASE | ENV | 5 | No | Envases y embalaje |
| `ENT` | ENTRADA | ENT | 4 | Sí | Entrada de mercancía (nº de entrada) |
| `FAB` | FABRICACION | FAB | 4 | Sí | Orden de fabricación |
| `PED` | PEDIDO | PED | 4 | Sí | Pedido de venta |
| `ALB` | ALBARAN | ALB | 4 | Sí | Albarán |

> Los nombres de las tres series de producto son **de ejemplo**: describen los
> productos de la demostración anterior. Hay que renombrarlas (`PUT
> /api/config/series/:codigo`) o dejarlas como están, pero conviene que el
> nombre coincida con la familia real, porque es lo que sale en la etiqueta.

**Las series de producto se crean solas** al dar de alta un producto
terminado: el alta de ficha deduce el prefijo del SKU (`PT-DES-750` → `DES`)
y crea la serie si falta (`asegurarSerieDeFamilia`). Eso evita el fallo
histórico de «familia creada a medias» y el error «La serie JAB no existe»
cuando se iba a meter stock.

**El prefijo máximo es de 4 caracteres**, y el nombre del producto es lo que
se imprime. Cambiar el prefijo **no reescribe el pasado**: los lotes ya
existentes conservan su código (`lots.code`).

**Los contadores** arrancan en 1 para el ejercicio en curso, porque la
migración 058 pone a cero las series de producto y las de entrada, y la función
`fn_siguiente_serie()` reinicia la serie cuando el año de la fila no es el
año de trabajo.

### 2.3 · Artículos: lo que hay que mirar en cada ficha

`POST /api/items` deduce el **SKU** si no viene (a partir del nombre), y el
prefijo de la serie en los productos terminados. Los campos que **no** se
inventan:

| Campo | Nota |
|---|---|
| `name` | Obligatorio. Mínimo 2 caracteres |
| `unit_id` | **Obligatorio**. Sin unidad no hay lote ni movimiento |
| `category_kind` | Lo decide la ruta: `raw_materials`, `packaging` o `products`. Cada módulo da de alta lo suyo |
| `format_label` | «750 ml», «1 L», «Bidón 20 L». Es lo que se imprime en la etiqueta y lo que se ve en el albarán |
| `purchase_cost`, `sale_price` | **En FCFA.** Ojo: el valor por defecto de `currency_code` en la tabla es `EUR`, así que hay que poner `currency_code = 'XOF'` explícitamente al dar de alta, o corregirlo después |
| `tax_rate` | Por defecto 0,21, que es el IVA de la semilla (`empresa.iva`) |
| `track_lots` | Por defecto `TRUE`, y **tiene que seguir así**: un artículo marcado sin control de lotes **no admite entradas** (error `SIN_CONTROL_DE_LOTES`) |
| `requires_expiry`, `shelf_life_days` | Si el producto lleva caducidad, hay que activarlo y decir cuántos días |
| `min_stock`, `max_stock` | El mínimo dispara las alertas de existencias |

**Un producto terminado no se puede archivar si tiene existencias** (CHECK
`archivar_solo_sin_stock`). Es deliberado: el inventario no puede quedarse
colgado de un artículo que ya no existe.

### 2.4 · Precios y formatos de venta

- `items.sale_price` y `items.purchase_cost` son los precios de referencia.
- `sale_formats` (`POST /api/config/formatos`) son las **cajas**: «Caja de
  12» de Lavavajillas. La cantidad del pedido sigue siendo **en unidades
  base** (24 botellas, no 2 cajas); la caja es la forma de venderla y de
  mostrarla. El formato pertenece a **un solo producto**.
- El **IVA** sale de `empresa.iva` salvo que el documento lleve el suyo.

### 2.5 · Tipo de cambio

La instalación deja **una sola fila**: EUR→XOF, 655,957, con fecha de
vigencia = el día de la instalación y origen `CATALOGO`.

- **No hay endpoint para meter tasas**: la tabla `exchange_rates` se escribe
  por script o por SQL. Si el euro se mueve, hay que insertar una fila nueva
  (`UNIQUE (from_code, to_code, effective_from)`: una tasa por día y par;
  meterla dos veces el mismo día es un UPDATE, no un duplicado).
- **Sin tasa no hay documento**: `tasaEn()` lanza `TASA_INEXISTENTE` (422)
  en lugar de inventar una cifra.
- La moneda base es el **franco CFA**, y la empresa factura en FCFA. El euro
  es la moneda de control. Solo hace falta una tasa viva si se compra o se
  vende en euros.

### 2.6 · Quién decide y cuándo

| Dato | Quién | Se mete en |
|---|---|---|
| Razón social, CIF, dirección, IVA | Dirección | Paso 2, punto 1 |
| Ejercicio en curso | Dirección | Paso 2, punto 2 |
| Series y prefijos | Dirección (con el jefe de producción) | Paso 2, punto 5 |
| Catálogo de productos y precios | Dirección + jefe comercial | Paso 2, puntos 6 y 8 |
| Recetas y rendimiento | Producción | Paso 2, punto 10 |
| Proveedores | Contabilidad | Paso 2, punto 7 |
| Tipo de cambio | Contabilidad | Paso 2, punto 9 |

---

## PASO 3 — EXISTENCIAS INICIALES

### 3.1 · La regla del módulo

> NINGUNA función escribe existencias directamente. Todas pasan por
> `moverStock` y, por tanto, por el libro mayor (`server/src/core/stock.js`).

Es decir: **todo lo que entra en almacén entra por la puerta de las
entradas**, y cada entrada deja tres cosas: un **lote**, un **movimiento** y
el **disponible** del artículo. No hay atajos.

### 3.2 · Cómo se mete

**Una línea** — `POST /api/inventory/recepciones` (pantalla *Entradas*):

```json
{
  "itemId": 12,
  "cantidad": 480,
  "caducidad": "2027-08-31",
  "proveedorId": 3,
  "loteProveedor": "L-2026-4412",
  "numeroAlbaran": "ALB/2026/0187",
  "costeUnitario": 350
}
```

Respuesta: el lote creado, el stock del artículo y un mensaje con el código
del lote.

**Un albarán entero** — `POST /api/inventory/recepciones/masivas`:

```json
{
  "numeroAlbaran": "ALB/2026/0187",
  "proveedorId": 3,
  "lineas": [
    { "itemId": 12, "cantidad": 480, "caducidad": "2027-08-31", "costeUnitario": 350 },
    { "itemId": 13, "cantidad": 500, "costeUnitario": 120 }
  ]
}
```

Una sola transacción para todas las líneas: o entra el albarán entero, o no
entra nada. Y es **idempotente**: si el cliente reintenta el mismo albarán, no
duplica la entrada.

**Requisitos que se incumplen = entradas que se rechazan:**

| Requisito | Error si falta |
|---|---|
| El artículo existe | `ARTICULO_NO_ENCONTRADO` |
| El artículo está activo | `ARTICULO_ARCHIVADO` |
| El artículo lleva control de lotes | `SIN_CONTROL_DE_LOTES` |
| La cantidad es un número mayor que cero | `CANTIDAD_INVALIDA` |
| El usuario tiene permiso de recepción | 403 `PERMISO_DENEGADO` |

> **No se usan los ajustes para la apertura.** `POST /api/inventory/ajustes`
> corrige existencias de **lotes que ya existen** (y los reparte por FEFO si
> no se indica lote). No crea lotes, y por tanto no deja trazabilidad. Para
> meter el stock de apertura, siempre `recepciones`.

### 3.3 · Qué es un lote

El lote es **la identidad de la mercancía**. No es un número de control
interno: es la unidad con la que el sistema responde a las preguntas que
importan en una fábrica.

- **Código**: `DES-2026-000001` (producto fabricado este año), `MP-00001`
  (materia prima), `ENV-00001` (envase). El de producto lleva el **año**,
  para que `DES-2026-000001` y `DES-2027-000001` no puedan ser el mismo
  número. Además, cada entrada tiene su propio **nº de entrada**, de la serie
  `ENT`, que no comparte contador con ningún lote.
- **Lo que guarda**: cantidad, disponible, fecha de caducidad, proveedor,
  lote del proveedor, número de albarán, coste unitario, documento, y de dónde
  vino (`PURCHASE` o `MANUAL_RECEPTION`).
- **Para qué sirve**:
  - **Trazabilidad hacia delante** (`GET /api/trazabilidad/lote/:id/adelante`):
    qué lotes concretos de materia prima entraron en este lote de producto, y
    en qué producción.
  - **Trazabilidad hacia atrás** (`GET /api/trazabilidad/lote/:id/atras`): en
    qué entregas salió este lote, y a qué clientes.
  - **Retirada (`recalls`)**: si hay un problema con un lote de materia
    prima, se sabe exactamente qué lotes de producto salieron de ahí, y a qué
    clientes se entregaron.
- **Orden de consumo (FEFO)**: se gasta primero lo que caduca antes, y a
  igualdad de caducidad, lo que entró antes; y si aún hay empate, el identificador
  del lote. El orden es determinista (migración 080), para que el libro de
  existencias sea reproducible.

### 3.4 · Qué debe traer el cliente para las existencias iniciales

Una fila por **lote real**, no por artículo. Si en el almacén hay tres
palés de la misma base pero con fechas de caducidad distintas, son tres
lotes: tres filas. Si no se distinguen, se puede meter un único lote con la
caducidad más próxima y una nota en `notas`, asumiendo que la trazabilidad
de ese artículo será más gruesa.

| Columna | Si no se sabe |
|---|---|
| Artículo y cantidad | **Imprescindible**: sin esto no hay entrada |
| Caducidad | `null`. Solo tiene sentido si el artículo tiene `requires_expiry` |
| Proveedor | `null`. Se pierde el origen, y con él la trazabilidad de compra |
| Lote del proveedor | `null`. La trazabilidad se apoya en el nuestro |
| Coste unitario | `null` o 0. El coste medio sale mal |
| Nº de albarán | `null`. Sin vínculo con la compra |

---

## PASO 4 — LA PRIMERA COMPRA Y LA PRIMERA VENTA DE PRUEBA

El objetivo de este paso es **cerrar el ciclo entero** con datos de prueba
antes de que entre el primer pedido real. Si el ciclo no cierra en pruebas, no
cerrará con un cliente esperando.

### 4.1 · La compra

`POST /api/purchases` → `POST /api/purchases/:id/enviar` → `POST
/api/purchases/:id/recibir`

| Paso | Qué hace | Qué necesita |
|---|---|---|
| Crear | Alta en borrador (`DRAFT`). **No toca el almacén** | Un proveedor (`suppliers`) y artículos con coste |
| Enviar | Borrador → pedida. Es el compromiso con el proveedor | Un proveedor con datos |
| Recibir | **Aquí entra la mercancía**: llama al motor de entradas, y la mercancía entra por la misma puerta que una apertura o un ajuste, heredando la trazabilidad por lotes | Artículos con `track_lots`, fechas de caducidad y lotes del proveedor |

- Una compra **enviada ya no se edita**: para corregir, se anula y se crea
  otra (`ORDEN_NO_EDITABLE`).
- **Anular** solo es posible si no ha entrado nada (`CANCELLED`).
- Quien registra compras es **Contabilidad** (`purchases:create`), no el
  administrador: el administrador aprueba, no compra.

### 4.2 · La producción

`POST /api/productions/planificar` (simulación, no toca nada) → `POST
/api/productions`

| Qué necesita | Por qué |
|---|---|
| Una **receta activa** del producto | La simulación y la producción leen `recipe_lines` |
| Materia prima **con lotes en stock** | La producción consume lotes concretos y anota `production_materials` |
| Envases con stock | Igual |
| `cantidad` y, si el producto lo tiene, `caducidad` | Se guarda en el lote |

Resultado: un lote de producto terminado (`DES-2026-000001`), el consumo de
lotes de materia prima y el vínculo de trazabilidad. La diferencia entre lo
planificado y lo obtenido es la **merma**, y los tres se guardan; no se
recalcula después.

### 4.3 · La venta, la entrega y el cobro

`POST /api/orders` → `/confirmar` → `/preparar` → entrega → cobro → caja

| Paso | Qué hace | Ojo |
|---|---|---|
| Crear pedido | `DRAFT`, con cliente y líneas. El precio sale de `items.sale_price` | Un pedido necesita **cliente** y **al menos una línea**; no se pueden vender materias primas ni envases |
| Confirmar | Reserva stock (`order_reservations`) | Si no hay stock: 409 `STOCK_INSUFICIENTE_PARA_CONFIRMAR`, con el detalle de lo que falta |
| Preparar | Pasa a preparado | Solo desde `RESERVED` |
| Entregar | `POST /api/deliveries` o el reparto (`POST /api/reparto/pedido/:id/entregar`) | Consume lotes por FEFO y deja la firma. Un repartidor solo ve **sus** entregas (`filtroDeAmbito`) |
| Cobrar | `POST /api/payments` con `pedidoId`, `metodo` y `referencia` | El cobro es **de un pedido** y, si se indica, **de una entrega**. Un segundo paso por la misma puerta no puede cobrar otra vez lo ya entregado (`PEDIDO_YA_PAGADO`) |
| Albarán | `POST /api/albaranes` desde el pedido, luego `/firmar`, `/entregar`, `/imprimir` | Es el papel que sale de la fábrica |
| Caja | `POST /api/caja/sesion` (fondo contado y moneda), `/movimientos`, `/cerrar` | La caja **concilia**: contrasta el dinero que la caja cuenta con los cobros que el repartidor hizo. Si no cuadra, se anota la diferencia |

Los métodos de pago son los 4 que trae la instalación: efectivo, Orange Money,
otro móvil y transferencia bancaria. Los tres últimos **piden referencia**.

### 4.4 · Qué hay que mirar al terminar

| Comprobación | Dónde |
|---|---|
| El lote de la compra tiene código, cantidad y disponible | Inventario → Entradas |
| La producción consumió los lotes de materia prima correctos | `GET /api/trazabilidad/lote/:id/adelante` |
| El pedido pasó de `DRAFT` a `CONFIRMED` | Ventas → Pedidos |
| La entrega consumió stock y dejó firma | Reparto |
| El cobro está contra el pedido y la entrega, con su referencia | Cobros |
| La caja cuadra con lo cobrado | Caja → cerrar sesión |
| El libro de movimientos tiene una entrada por cada hecho | Inventario → Movimientos |

---

## PASO 5 — COMPROBACIONES

Lista para repasar con el cliente delante. Cada línea es una comprobación, no
una opinión.

### 5.1 · Acceso y permisos

- [ ] `POST /api/auth/login` con cada usuario: entra y **le salta el cambio de
      contraseña** la primera vez.
- [ ] `GET /api/auth/me` devuelve los permisos esperados del rol.
- [ ] Un **COMMERCIAL** no ve la pantalla de Usuarios, ni de Permisos, ni de
      Configuración, y **no** puede crear comerciales ni zonas ni puntos.
- [ ] Un **DELIVERY** puede registrar una entrega y **no** puede abrir un
      albarán.
- [ ] Un **CAJAJERO** ve los cobros y **no** puede crear un pedido ni un gasto.
- [ ] Un **PRODUCTION** puede lanzar una producción (`production:create`).
- [ ] Un **ACCOUNTING** puede registrar una compra (`purchases:create`).
- [ ] Un **JEFE_COMERCIAL** gestiona comerciales, zonas y objetivos, y **no**
      toca usuarios, caja ni producción.
- [ ] El **ADMIN** lo puede todo, y su lista trae los 196 permisos.

### 5.2 · Ciclo completo

- [ ] Una compra: crear → enviar → recibir → la mercancía aparece en stock
      **con lote**.
- [ ] Una producción: el producto sale con su lote y consume los lotes de
      materia prima.
- [ ] Una entrega: el repartidor la registra, se descuenta stock y queda
      firmada.
- [ ] Un cobro: entra por el pedido y por la entrega, con su referencia.
- [ ] Una caja: se abre con el fondo contado, se mueven los cobros, se cierra
      y **cuadra** (o la diferencia queda anotada).
- [ ] Un albarán: se imprime con los datos de la empresa, el cliente, los
      lotes y los precios.

### 5.3 · Trazabilidad

- [ ] Desde un lote de producto se ven los lotes de materia prima que
      consumió.
- [ ] Desde un lote de materia prima se ven las entregas en las que salió.
- [ ] El consumo es por FEFO: sale primero lo que caduca antes.

### 5.4 · Copia de seguridad

- [ ] `GET /api/backup/volcado` devuelve un volcado (permiso `settings:edit`).
- [ ] La copia **se ha restaurado y se ha abierto**: una copia que nunca se
      ha restaurado es una carpeta con confianza
      (`docs/RECUPERACION-Y-OPERACION.md`, apartado 4).
- [ ] La copia está **fuera de Render** (Cloudflare R2, Backblaze B2 o AWS S3),
      no en el mismo sitio que el original.
- [ ] La base **no** está en plan gratuito. La PostgreSQL gratis de Render
      caduca al día 30 y borra la base el día 44.

---

## 6 · RIESGOS

### 6.1 · Qué se rompe si falta un dato

| Falta o va mal | Qué pasa |
|---|---|
| Artículo sin unidad | No hay lote ni movimiento. La entrada se rechaza |
| Artículo con `track_lots = FALSE` | **No admite entradas**: error `SIN_CONTROL_DE_LOTES` |
| Producto terminado sin serie | Al numerar el lote: «La serie X no existe. Créala en Configuración → Numeración». El alta de ficha la crea sola; el problema es un producto dado de alta por SQL |
| Receta sin líneas o sin cantidad base | No se puede producir ni calcular el coste |
| Cliente sin comercial asignado | No aparece en la cartera de nadie, y el filtro de ámbito lo esconde |
| Comercial sin `com_perfiles` | No existe para el módulo comercial: sin zonas, sin objetivos, sin ranking |
| Objetivo comercial ausente | El comercial **no entra en ningún ranking**. Un hueco es un hueco, no un cero |
| Sin tipo de cambio para la fecha | El documento **no sale** (`TASA_INEXISTENTE`). Es mejor que emitirlo con una cifra inventada |
| Precio a 0 | Se vende a 0 FCFA. `items.sale_price` tiene `DEFAULT 0` y el sistema **no avisa** |
| Moneda por defecto `EUR` en un artículo | El artículo queda en euros mientras la empresa factura en FCFA. Hay que poner `currency_code = 'XOF'` al dar de alta |
| Factura sin caja abierta | El dinero se cobra pero no se concilia: los cobros se quedan `PENDING` y el repartidor aparece debiendo |
| Existencias metidas por ajustes | No hay lote, no hay trazabilidad, y una retirada de lote no se puede reconstruir |
| Producto archivado con existencias | La base **no lo permite** (`archivar_solo_sin_stock`). Es a propósito |

### 6.2 · Qué se rompe si se hace en el orden equivocado

| Orden incorrecto | Consecuencia |
|---|---|
| Dar de alta un cliente **antes** de crear al comercial | El cliente queda sin cartera, y corregirlo después es trabajo manual |
| Registrar existencias **antes** del catálogo | No hay `itemId` al que colgar el lote: la entrada se rechaza |
| Fabricar **antes** de tener la receta | No hay consumo de materia prima que registrar: la trazabilidad nace rota |
| Cobrar **antes** de entregar | El cobro se cuelga de un pedido y de una entrega que no existen (`sales_order_id` y `delivery_id` son claves foráneas) |
| Confirmar un pedido **antes** de reponer stock | 409 `STOCK_INSUFICIENTE_PARA_CONFIRMAR`, con el detalle de lo que falta |
| Cambiar el ejercicio **antes** de abrir la caja del año nuevo | Las series del año nuevo empiezan en 1, y el histórico del anterior se conserva en `config_series_ejercicio` |
| Meter el tipo de cambio **después** de emitir documentos en euros | Esos documentos se emitieron con la tasa de la fecha; el cobro guarda la tasa **congelada** (`payments.exchange_rate`), y por eso no se recalcula |

### 6.3 · Pasos irreversibles

| Paso | Por qué no se puede volver atrás |
|---|---|
| **Una migración aplicada** | El migrador comprueba el *checksum*: si el fichero cambia, se niega a arrancar. Las migraciones no tienen `down`. Se corrige con una migración nueva |
| **Renumerar lotes ya creados** | Prohibido por diseño. `lots.code` es único y guarda su código; cambiar un prefijo no reescribe el pasado (`config_series.prefijo_anterior` guarda el viejo y avisa) |
| **Anular un pedido entregado** | No se anula: **se devuelve** (`RETURNED`). Son dos hechos distintos en el libro |
| **Anular una compra con mercancía recibida** | Solo se anula si no ha entrado nada |
| **Borrar el historial de un lote** | El libro de movimientos y la trazabilidad apuntan a él. Un recall depende de esa cadena |
| **Cambiar la tasa de un día ya usada** | El documento guarda la tasa congelada. Cambiarla a posteriori es falsear un papel |
| **Cambiar el prefijo de una serie** | El prefijo es lo que va en el código de los lotes nuevos; los antiguos conservan el suyo, y no se renumeran |

---

## 7 · QUIÉN DECIDE

| Dato | Responsable | Por qué lo decide esa persona |
|---|---|---|
| Razón social, CIF, domicilio, teléfono, email, IVA | **Dirección** | Es lo que se imprime en todos los papeles |
| Moneda de la empresa y forma de pago por defecto | **Dirección** | La empresa factura en FCFA; el euro es la moneda de control |
| Ejercicio en curso y series de numeración | **Dirección** (con **Producción**) | Decide qué año llevan los códigos de lote y de documento |
| Catálogo de productos terminados (nombre, formato) | **Producción** + **Dirección** | Son los productos que se fabrican |
| **Precios de venta** | **Jefe comercial** + **Dirección** | Es la política de precio del negocio |
| Costes y precios de compra | **Contabilidad** | Es el número que se negocia con el proveedor |
| IVA y fiscalidad | **Contabilidad** | Con el valor por defecto (21 %) salvo que la dirección diga otra cosa |
| Materias primas, envases y **recetas** (con rendimiento y merma) | **Producción** | Nadie más sabe qué se mezcla ni cuánto sale de cada tanda |
| Stock mínimo y máximo por artículo | **Almacén** + **Producción** | Es quien ve el almacén y sabe el mínimo que hay que tener |
| **Existencias iniciales** (cantidad por lote, caducidad, lote del proveedor) | **Almacén** | Se cuentan en el almacén, lote a lote, con la etiqueta del proveedor delante |
| Proveedores (contacto, plazo de pago, NIF) | **Contabilidad** | Las condiciones las negocia contabilidad |
| Clientes (datos, zona, plazo de pago, límite de crédito) | **Jefe comercial** | Su cartera es suya |
| Asignación de zonas y porcentajes | **Jefe comercial** | Decide quién cubre qué |
| Objetivos por comercial y por zona | **Jefe comercial** + **Dirección** | Un objetivo es una decisión, no un dato |
| Reglas de puntos y **porcentajes de comisión** | **Jefe comercial** + **Dirección** | Es la política de incentivación |
| Tipo de cambio EUR→XOF | **Contabilidad** | Es quien lo necesita para comprar |
| **Dinero inicial de caja** | **Caja** (cajero) + **Contabilidad** | Se cuenta delante de la caja y se anota |
| Usuarios y roles | **Dirección** (los crea el ADMIN) | Los permisos son política de la empresa |
| Copia de seguridad y su almacenamiento | **Dirección** + quien administra Render | Una copia en el mismo sitio que el original es un espejo, no una copia |

---

## ANEXO · REFERENCIAS DEL CÓDIGO

| Qué | Dónde |
|---|---|
| Semilla (roles, permisos, unidades, monedas, empresa, zonas, categorías, gastos) | `server/src/db/semillas.js` |
| Instalador en dos pasadas | `server/src/db/instalar.js` |
| Instalador por línea de órdenes | `server/src/db/cli-instalar.js` |
| Creación del administrador | `server/herramientas/crear-admin.mjs` |
| Arranque (instala, siembra, crea admin) | `server/src/index.js` |
| Módulos y acciones de permiso | `server/src/security/permisos.js` |
| Política de contraseñas | `server/src/security/passwords.js`, `server/src/modules/auth/servicio.js` |
| Entradas y lotes | `server/src/core/inventario.js`, `server/src/core/stock.js`, `server/src/core/codigos.js` |
| Series de numeración | `db/migrations/056_series_numeracion.sql`, `057`, `058`; `fn_siguiente_serie()` |
| Geografía de Mali | `db/migrations/028_regiones_mali.sql`, `034_5`, `036`, `046` |
| Guardián de la 035 | `db/migrations/035_sin_localidades.sql` |
| Monedas y tipo de cambio | `db/migrations/020_precision_y_tasa.sql`, `021_monedas.sql`, `server/src/core/dinero.js` |
| Roles y permisos reales | `db/migrations/037_permisos_reales.sql` |
| Operación y copias | `docs/RECUPERACION-Y-OPERACION.md`, `docs/BASE-DE-DATOS.md`, `render.yaml` |

---

*Documento escrito leyendo el código del repositorio `sahel-erp` (rama
`main`). Las cifras —196 permisos, 8 roles,
categorías, 7 gastos, 9 series, 88 tablas— están contadas en los ficheros que
se citan arriba, no estimadas.*
