# Sahel ERP — Documentación

Aplicación de gestión para la fábrica y distribución de productos de higiene en
Mali. Construida desde cero, separada por completo de la aplicación anterior.

**Producción:** https://sahel-erp.onrender.com

## Documentación

- **[docs/ARQUITECTURA.md](docs/ARQUITECTURA.md)** — el modelo entero: entidades,
  relaciones, estados, permisos, flujos y las reglas que el sistema garantiza.
- **[docs/DESPLIEGUE.md](docs/DESPLIEGUE.md)** — los entornos y cómo se
  separan.
- **[docs/SEGURIDAD.md](docs/SEGURIDAD.md)** — modelo de autenticación, sesiones
  y permisos.
- **[docs/AUDITORIA-FUNCIONAL.md](docs/AUDITORIA-FUNCIONAL.md)** — el estado
  real de cada módulo, módulo por módulo.
- **[docs/RECUPERACION-Y-OPERACION.md](docs/RECUPERACION-Y-OPERACION.md)** —
  **el manual de operación**: cómo levantar el sistema, los planes y sus
  costes, las copias de seguridad, el simulacro de restauración, la vigilancia
  y qué hacer si algo se rompe.
- **[docs/INFORME-RECUPERACION.md](docs/INFORME-RECUPERACION.md)** — el informe
  de la recuperación de diciembre de 2026: qué pasó, qué se ha recuperado y
  qué falta.
- **[docs/ANTES-DE-PUBLICAR.md](docs/ANTES-DE-PUBLICAR.md)** — **lo que hay que
  decidir antes de publicar**: el coste exacto, las pruebas que se han hecho, lo
  que queda pendiente y las autorizaciones que hacen falta.
- **[docs/PLAN-INICIALIZACION.md](docs/PLAN-INICIALIZACION.md)** — el plan de la base
  de datos nueva: qué se reconstruye solo, qué hay que volver a crear, en qué
  orden y cómo se comprueba.
- **[docs/RENDER-SOPORTE-Y-COPIAS.md](docs/RENDER-SOPORTE-Y-COPIAS.md)** — qué dice
  la documentación oficial de Render sobre las bases gratuitas, las copias y la
  recuperación, con los enlaces y las plantillas para pedir el ticket a soporte.

## Estructura

```
sahel-erp/
├── render.yaml            La infraestructura de producción, en código
├── db/
│   └── migrations/        SQL versionado, solo hacia adelante
├── infra/                 Copias de seguridad, restauración, vigilancia
├── server/
│   ├── src/
│   │   ├── config/        Variables de entorno, validadas al arrancar
│   │   ├── db/            Cliente, migrador, semillas, instalador
│   │   ├── security/      Hash, tokens, sesiones, permisos
│   │   └── core/          Libro mayor de stock, FEFO
│   └── tests/             Pruebas sobre PostgreSQL real
└── docs/
```

## Puesta en marcha

```bash
npm install

# Obligatorio: sin esto la aplicación no arranca (a propósito)
export JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")

# Desarrollo: PostgreSQL local en WASM, sin instalar nada
npm run migrate     # crea el esquema y los datos del sistema
npm run dev         # arranca la API en el puerto 3000

# Un administrador, cuando la base está vacía
ADMIN_PASSWORD='una contraseña larga' npm run crear-admin

# Pruebas
npm test               # núcleo: stock, lotes, permisos, auditoría
npm run test:auth      # autenticación, sesiones, usuarios, roles
npm run test:instalador # arranque de una base desde cero
npm run test:all       # las dos primeras
```

Para trabajar contra un PostgreSQL de servidor, basta con `DATABASE_URL`:

```bash
DATABASE_URL=postgresql://usuario:clave@host/base npm run instalar
```

Y la prueba de end to end, contra un PostgreSQL de verdad:

```bash
node server/tests/e2e-postgres-real.mjs
```

## En producción

| Qué | Dónde |
|---|---|
| La infraestructura | [`render.yaml`](render.yaml), aplicado como *Blueprint* |
| La copia diaria | `infra/respaldo-postgres.sh`, en una tarea programada |
| El simulacro de restauración | `infra/drill-restauracion.sh`, los domingos |
| La vigilancia | `infra/vigilancia.sh` y `.github/workflows/vigilancia.yml` |
| La comprobación | `infra/verificar-produccion.sh` |
| La validación del fichero | `infra/validar-blueprint.py` |

```bash
# Comprobar que el fichero de infraestructura encaja con el esquema de Render
python3 infra/validar-blueprint.py

# Comprobar que la aplicación responde como tiene que responder
bash infra/verificar-produccion.sh
```

## Reglas que no se negocian

1. **El stock vive solo en los lotes.** La tabla `items` no tiene columna de
   stock, y eso es deliberado: nadie puede escribir existencias donde no hay
   dónde hacerlo.
2. **Toda escritura pasa por una transacción.** Si algo falla a mitad, no queda
   nada a medias.
3. **El libro mayor manda.** `stock_movements` es la explicación de cada cambio
   de existencias, y no se puede editar ni borrar.
4. **Reservar no es consumir.** El stock baja una sola vez, al entregar.
5. **Los permisos se comprueban en el backend**, no solo ocultando botones.
6. **Ningún dato de ejemplo.** Ni clientes, ni pedidos, ni artículos de prueba.
   Los carga la empresa.
7. **Ningún secreto en el repositorio.** Si falta una variable obligatoria, la
   aplicación no arranca.
8. **Las migraciones son inmutables.** Si una ya se aplicó, no se toca: se
   corrige con una migración nueva.
9. **La salud mira la base.** `/api/health` no dice «estoy vivo» sin comprobar
   que la base conteste, porque un servicio sano con la base caída no es sano.

## Módulos

| Módulo | Estado |
|---|---|
| Usuarios, autenticación, sesiones, roles y permisos | ✅ Terminado |
| Clientes y fichas de cliente | ✅ Terminado |
| Zonas, mapa comercial, ranking y fichas | ✅ Terminado |
| Visitas, seguimiento, tareas e incidencias | ✅ Terminado |
| Pedidos y tarifas | ✅ Terminado |
| Preparación, albaranes y entregas | ✅ Terminado |
| Cobros, pagos, caja y cierre diario | ✅ Terminado |
| Comisiones comerciales | ✅ Terminado |
| Materias primas, envases, lotes | ✅ Terminado |
| Recetas y producción | ✅ Terminado |
| Stock, movimientos y trazabilidad | ✅ Terminado |
| Compras, proveedores y gastos | ✅ Terminado |
| Historial, auditoría y copias | ✅ Terminado |

El detalle de cada uno está en
[docs/AUDITORIA-FUNCIONAL.md](docs/AUDITORIA-FUNCIONAL.md).
