# SOPORTE DE RENDER Y COPIAS DE SEGURIDAD — Sahel ERP

**Incidencia:** base de datos Render PostgreSQL `dpg-db503sbrjlhs73bugiv0-a` eliminada.
**Fecha del informe:** 2026-12-12.
**Alcance:** únicamente la política oficial de Render (documentación pública, especificación OpenAPI y página de estado). No se ha ejecutado ni tocado el ERP.

---

## 1. VEREDICTO (leer primero)

### ❌ NO. Según la documentación oficial de Render, no existe ninguna vía para recuperar esa base de datos ni ninguna copia de ella retenida por Render.

La frase decisiva, textual, de Render:

> **"Render does not retain backups or snapshots of a deleted database instance!"**
> *Make sure to download any necessary backups before deleting your database.*
>
> — Render, "Deleting your database", https://render.com/docs/postgresql-creating-connecting.md

Y el argumento se cierra por el propio plan que usábamos:

> **"Free Render Postgres databases don't support any form of *backups*."**
>
> — Render, "Free Postgres", https://render.com/docs/free.md

Consecuencias lógicas, todas respaldadas por texto oficial (ver §2):

| Pregunta | Respuesta | Fuente oficial |
| --- | --- | --- |
| ¿Hubo PITR (recuperación punto-en-el-tiempo) sobre esa base? | **No.** Render solo respalda continuamente las bases **de plan de pago**. Las gratuitas no tienen PITR. | https://render.com/docs/postgresql-backups.md |
| ¿Hubo "export"/dump lógico en el dashboard? | **No.** Render no crea respaldos lógicos para bases gratuitas. | https://render.com/docs/postgresql-backups.md |
| ¿Queda alguna copia o snapshot tras el borrado? | **No.** Render no retiene respaldos ni snapshots de una instancia eliminada. | https://render.com/docs/postgresql-creating-connecting.md |
| ¿La API de Render puede "deshacer" el borrado o listar el recurso eliminado? | **No.** No existe estado `deleted` para Postgres; los listados solo devuelven recursos vivos; `DELETE` es irreversible. | https://api-docs.render.com/openapi/render-public-api-1.json |
| ¿Hay un comando de CLI para volcar la base? | **No.** No existe `render db dump` ni equivalente (ver §5). | https://render.com/docs/cli-reference.md |

### Condiciones en las que SÍ habría sido recuperable (y por tanto, por qué hoy no lo es)

La única ventana de recuperación que existía se **cerró sola**:

1. La base expiró a los **30 días** de su creación (~2026-10-31, cálculo nuestro a partir de la política; la creación fue "principios de octubre de 2026").
2. Tras expirar, hubo un **período de gracia de 14 días** para subirla a un plan de pago (hasta ~2026-11-14).
3. Al terminar el período de gracia, Render **eliminó la base con todos sus datos** (~mediados de noviembre de 2026). Esto coincide con la fecha en que el cliente la perdió y con el hecho de que hoy no exista instancia alguna.

> Nota: incluso dentro del período de gracia la base ya era **inaccesible** ("An expired Free database is inaccessible unless you upgrade it to a paid compute plan"). La única acción salvadora era **pagar para conservarla**, no conectarse.

### Qué queda sí, y qué hay que hacer HOY

1. **Abrir el ticket con soporte de Render** (plantillas listas en §6). Aunque la documentación dice que no hay copia, el soporte puede (a) **confirmar el evento de borrado y su fecha exacta**, y (b) verificar internamente si existe alguna retención no publicada. No hay garantía de éxito y **no está documentado** que Render haga excepciones de buena voluntad: *"no verificado"*.
2. **Buscar el dato en otras fuentes, que ya no dependen de Render**: el directorio local `.pgdata` del propio proyecto, los artefactos de respaldo ya generados (`sahel-erp-codigo.tar.gz`, `respaldo-automatico.sh`) y cualquier volcado `pg_dump` que el cron job haya producido antes de la eliminación. Este es de hecho el **único camino real de recuperación de los datos**.
3. Dejar constancia documental (este informe + capturas + logs) por si Render ofrece compensación comercial.

### Riesgo residual del caso "503 suspended"

El servicio web `sahel-erp` devuelve **HTTP 503 con la cabecera `x-render-routing: suspend`**. Según la documentación, un servicio web gratuito puede ser suspendido por Render por exceder sus horas incluidas sin método de pago. *Fuente: https://render.com/docs/free.md*. **No verificado** que la suspensión del 503 tenga la misma causa que la eliminación de la base: puede ser un fenómeno independiente (límite de horas/uso del plan gratuito) que conviene consultar en el mismo ticket. Sea cual sea la causa, **la suspensión del servicio web es independiente de la eliminación de la base de datos**: la base ya no existe y no se puede "reactivar" reactivando el servicio.

**Comprobado de nuevo el 12 de diciembre de 2026 a las 05:28 UTC**, con la
publicación ya preparada y lista:

```
HTTP/2 503
x-render-routing: suspend
content-type: text/html; charset=utf-8

<title>Service Suspended</title>
This service has been suspended.
```

O sea: la web sigue igual de parada que hace días, y la parada la pone Render
antES de que el ERP llegue a ejecutarse. No es el ERP que falla: no hay ni un
código nuestro en la petición. La API de Render, con la clave de API, tiene
un endpoint `POST /v1/services/{id}/resume` que es el que quita esto, y
`suspenders` en el servicio, que dice el MOTIVO por el que Render lo tiene
parado. Son las dos primeras cosas que hace `infra/publicar.sh`.

---

## 2. POLÍTICA DOCUMENTADA DE LAS BASES POSTGRES GRATUITAS DE RENDER

Fuente principal: **https://render.com/docs/free.md** (sección "Free Postgres").

### 2.1 Creación, expiración y período de gracia (texto literal)

> **"30-day limit**
>
> *Free Render Postgres databases expire 30 days after creation.* An expired Free database is inaccessible unless you upgrade it to a paid compute plan. After a Free database expires, you have a grace period of 14 days to upgrade it to a paid compute plan. After the grace period, Render *deletes* the database (along with all of its data). Render notifies you via email when you're approaching a Free database expiration, and then again when you're approaching the end of the grace period."
>
> — https://render.com/docs/free.md

Puntos clave, en las palabras de Render:

- **Expiración:** 30 días desde la creación.
- **Período de gracia:** 14 días para **subir a un plan de pago** (no para "desbloquear" la base).
- **Al final del período de gracia:** la base **se elimina junto con todos sus datos**. No hay "reversión".
- **Avisos:** Render avisa por email al acercarse la expiración y de nuevo al acercarse el fin del período de gracia.

Otros límites del plan gratuito (misma URL): solo **una** base PostgreSQL gratuita activa por workspace, **1 GB** de almacenamiento, sin pooling gestionado, y sin **ninguna forma de backup**:
> "Free Render Postgres databases don't support any form of *backups*." — https://render.com/docs/free.md

### 2.2 Cronología de nuestra incidencia (cálculo nuestro, no de Render)

| Momento | Hecho | Fuente del hecho |
| --- | --- | --- |
| ~2026-10-01 | Creación de `dpg-db503sbrjlhs73bugiv0-a` | Hecho verificado por el cliente |
| 2026-10-18 | Consulta exitosa contra la base (base viva) | Hecho verificado por el cliente |
| ~2026-10-31 | Expiración (30 días) | Cálculo propio sobre https://render.com/docs/free.md |
| ~2026-11-14 | Fin del período de gracia (14 días) | Cálculo propio sobre https://render.com/docs/free.md |
| ~2026-11 | **Eliminación definitiva de la base y de sus datos** | Cálculo propio, coherente con la ausencia actual |
| 2026-12-12 | Servicio `sahel-erp` en 503 `x-render-routing: suspend`; base inexistente | Hecho verificado por el cliente |

El servicio **no fue "suspendido" por el cliente**: la eliminación automática por expiración es la causa más probable, y el 503 es un estado distinto.

### 2.3 Qué ocurre con los DATOS al final (respuesta explícita)

- Al expirar: los datos **siguen existiendo** pero la base es **inaccesible** hasta que se pague un plan.
- Al terminar el período de gracia: la base **se elimina con todos sus datos**. No hay congelación, no hay copia en frío, no se puede "reactivar" pagando tarde.
- Tras la eliminación: **Render no retiene ni backups ni snapshots** de la instancia eliminada (cita textual en §1).

---

## 3. RESPALDOS, PITR Y EXPORTS: QUÉ EXISTE Y QUÉ NO

Fuente principal: **https://render.com/docs/postgresql-backups.md**.

### 3.1 PITR (recuperación punto-en-el-tiempo) — solo plan de pago

> "Render continually backs up **paid** Render Postgres databases to provide *point-in-time recovery* (*PITR*). This enables you to restore your database to a previous state from the past few days, so you can recover from an accidental table drop or other data loss. Render stores backups in the same region as your database. Your database's available recovery window depends on your workspace plan:"
>
> | Workspace plan | Recovery window |
> | --- | --- |
> | *Hobby* | Past 3 days |
> | *Pro* or higher | Past 7 days |
>
> — https://render.com/docs/postgresql-backups.md

Y, sin ambigüedad:

> "**Render does not provide recovery capabilities for databases on the Free compute plan.**" — https://render.com/docs/postgresql-backups.md

Ventana de PITR confirmada también en la página de precios (Hobby = 3 días; Pro/Scale/Enterprise = 7 días): https://render.com/pricing

> "**Upgrading from Hobby does not retroactively "backfill" your recovery window.** Instead, your existing 3-day window extends to 7 days going forward." — https://render.com/docs/postgresql-backups.md

**Implicación para nosotros:** aunque la base hubiera seguido viva, el PITR de Hobby (3 días) solo habría permitido recuperar hacia atrás 3 días. No habría servido para recuperar meses de movimientos de stock. Y **una vez eliminada la instancia, el PITR deja de tener cualquier objeto**: no hay instancia sobre la que ejecutar la restauración.

### 3.2 Exports lógicos (dump manual desde el dashboard)

> "You can create and export logical backups of your database in the Render Dashboard. ... Render retains logical backups for seven days after creation, regardless of your workspace plan."
>
> "**Render does not create logical backups for databases on the Free compute plan.**"
>
> "To create a logical backup for a free instance, do any of the following:
> - Use the `pg_dump` utility from your local machine, as described below.
> - First upgrade your compute plan, then trigger a backup."
>
> — https://render.com/docs/postgresql-backups.md

Puntos clave: los exports lógicos solo existen en el dashboard de bases **de pago**, se conservan **7 días** y **no existen en el plan gratuito**. Es decir, nuestra base no debería tener ni un solo export lógico.

### 3.3 WAL / retención para bases eliminadas

- Render archiva WAL para el PITR de las bases de pago: existen eventos de plataforma documentados `postgres_wal_archive_failed` ("Point-in-time recovery failed a WAL archive for a Render Postgres database"), `postgres_pitr_checkpoint_started/_completed/_failed` y `postgres_restore_succeeded/_failed` — https://render.com/docs/webhooks.md. Todo ello aplica a instancias **vivas** de pago.
- **Detalle relevante:** la lista de eventos de webhook de Render Postgres (`postgres_created`, `postgres_available`, `postgres_unavailable`, `postgres_restarted`, `postgres_backup_*`, `postgres_pitr_*`, `postgres_wal_archive_failed`…) **no incluye ningún evento de borrado de base** (no hay `postgres_deleted`). Y los webhooks **requieren plan Pro o superior** ("Webhooks require a Pro plan or higher."). En un workspace gratuito (Hobby) el cliente **no tenía ninguna señal automática de la eliminación**: ni webhook, ni export de audit log, ni email (a menos que se haya revisado la bandeja).
- **No verificado** que exista alguna retención en frío, "soft delete" o archivo de WAL de una instancia ya eliminada. Y la propia documentación lo zanja en sentido contrario: *"Render does not retain backups or snapshots of a deleted database instance!"* (https://render.com/docs/postgresql-creating-connecting.md). Tratar como **no existe**.

### 3.4 Snapshots de disco persistente (NO aplica aquí)

Render crea un snapshot automático cada 24 h de los **discos persistentes**, disponibles 7 días, y restaurables desde el dashboard:

> "Render automatically creates a snapshot of your persistent disk once every 24 hours. ... Snapshots are stored in the same region as your service and are available for seven days after creation." — https://render.com/docs/disks.md

Esto **no aplica** a nuestra base: un Render Postgres gestionado no es un disco persistente, y Render advierte expresamente de no restaurar snapshots de disco sobre bases de datos propias:

> "Do not restore a snapshot of a disk that's used for a custom database instance. ... your database might restore to a corrupted state. Instead, create regular backups of your database using a tool like `mysqldump` ... or `mongodump` ..." — https://render.com/docs/disks.md

Además, en cualquier caso, los snapshots de disco se habrían perdido hace semanas.

---

## 4. SOPORTE DE RENDER: CANALES OFICIALES Y QUÉ PUEDE HACER

### 4.1 Canales (con dirección exacta)

| Canal | Enlace / dirección | Fuente oficial |
| --- | --- | --- |
| **Soporte de Render (canal principal)** | **https://dashboard.render.com?contact-support** — desde el dashboard, botón de contacto | Enlace definido en la propia documentación: https://render.com/docs/postgresql-backups.md ; https://render.com/docs/community.md ; https://render.com/docs/postgresql-creating-connecting.md |
| **Correo de soporte** | **support@render.com** | Campo `info.contact.email` de la especificación OpenAPI pública: https://api-docs.render.com/openapi/render-public-api-1.json ; citado también en https://render.com/docs/configure-cloudflare-dns.md y https://render.com/docs/log-streams.md (corpus oficial: https://render.com/llms-full.txt) |
| **Estado del servicio (incidentes)** | **https://status.render.com** | Página oficial de estado; a fecha 2026-12-12: "All Systems Operational", sin incidentes reportados desde el 28-11-2026 |
| **Discord (NO es soporte oficial)** | Invitación en la página de comunidad: https://render.com/docs/community.md | "**Render's Discord community is not an official support channel.**" (https://render.com/docs/community.md) |
| **DevRel (solo migración del foro, no soporte)** | devrel@render.com | https://render.com/docs/community.md — el foro comunitario fue sunset el 24-03-2026 |
| **Solicitud de función nueva** | https://feedback.render.com/features | https://render.com/docs/notifications.md |

### 4.2 Qué declara Render sobre su capacidad de restauración

> "**Need to recover lost data? *Start here.*** *We're happy to help with restores and disaster recovery.* Reach out to our support team in the Render Dashboard."
>
> — https://render.com/docs/postgresql-backups.md

Y en la página de borrado (la frase que cierra el caso):

> "**Render does not retain backups or snapshots of a deleted database instance!** Make sure to download any necessary backups before deleting your database."
>
> — https://render.com/docs/postgresql-creating-connecting.md

**Conclusión:** Render ofrece ayuda con **restauraciones** (PITR sobre instancias de pago existentes) y con **recuperación ante desastres** en el sentido de PITR/exports. **No** ofrece, ni promete, restauración de una instancia **eliminada** — y para una base gratuita que nunca tuvo backups, no hay nada que restaurar. Por tanto: **la expectativa realista de éxito del ticket es baja**, pero el ticket sigue siendo obligatorio por tres motivos: (1) confirmar la fecha y el motivo exactos del borrado, (2) descartar internamente cualquier retención no publicada, (3) dejar constancia para una eventual compensación.

El FAQ de Render indica que el soporte cubre "Which types of issues can Render's support team help with? Please see [When to contact support](https://render.com/docs/troubleshooting-deploys.md#when-to-contact-support)" (https://render.com/docs/faq.md). **No verificado** que el ticket se atienda dentro de un SLA concreto para el plan gratuito (compromiso de tiempo de respuesta de Render para workspaces Hobby: no verificado).

### 4.3 Responsabilidad y límites de responsabilidad (útil para un reclamo)

- "All data on Render's servers are subject to deletion, alteration or transfer. ... any data, User Account history and User Account content residing on Render's servers, may be deleted, altered, moved or transferred at any time for any reason in Render's sole discretion, with or without notice and with no liability of any kind." — https://render.com/terms
- "The Service is provided on an **'as is'** and 'as available' basis. Use of the Service is at your own risk." (Sección "No Warranty") — https://render.com/terms
- Límite de responsabilidad: "...in no event shall Render be responsible for any damage, loss or injury... exceeding the amount you paid to Render hereunder or **$100.00**, whichever is greater." — https://render.com/terms
- Responsabilidades del cliente, entre otras: "Developing and maintaining their own business continuity and disaster recovery plans" — https://render.com/terms (corpus oficial: https://render.com/llms-full.txt)

Esto **no invalida** un posible gesto comercial de Render, pero fija la expectativa realista: no hay indemnización automática.

---

## 5. LA API DE RENDER Y EL CLI: LO QUE DICEN (Y LO QUE NO DICEN)

### 5.1 API REST — no hay estado "eliminado" consultable

Especificación OpenAPI pública: **https://api-docs.render.com/openapi/render-public-api-1.json** (documentación: https://render.com/docs/api.md)

- **Borrado irreversible.** Endpoint `DELETE /postgres/{postgresId}`: *"Delete a Postgres instance by ID. **This operation is irreversible, and all data will be lost.**"* (respuesta `204 Postgres instance deleted`).
- **No existe estado "deleted" para Postgres.** El enum `databaseStatus` es: `creating, available, unavailable, config_restart, suspended, maintenance_scheduled, maintenance_in_progress, recovery_failed, recovery_in_progress, unknown, updating_instance`. No hay `deleted` ni `archived`.
- **El listado no devuelve borrados.** `GET /postgres` acepta `name, region, suspended, createdBefore, createdAfter, updatedBefore, updatedAfter, ownerId, environmentId, includeReplicas, cursor, limit`. No hay parámetro `includeDeleted` / `status=deleted`. `GET /postgres/{id}` de una instancia borrada responde **404**; los endpoints de export responden 404/410 (*"The requested resource is no longer available."*).
- **Los exports requieren la instancia viva.** `GET /postgres/{postgresId}/export` = *"List exports for a Postgres instance by ID"*; `POST /postgres/{postgresId}/export` = *"Create an export of a Postgres instance by ID"*. Con la base eliminada, ambos devuelven 404/410. **No hay dump posible desde la API.**
- **El campo `expiresAt` existe solo para bases gratuitas:** *"The time at which the database will be expire. Applies to free tier databases only."* (esquema `postgres`). Si el equipo del cliente conserva acceso al dashboard y a una API key, el último valor de `expiresAt` / `createdAt` sirve como evidencia documental.
- **Auditoría de eventos:** existe el evento `DeletePostgresEvent` (*"A Render Postgres database was deleted."*) y `SuspendPostgresEvent` / `ResumePostgresEvent`, exportables desde **Workspace > Settings > Audit Logs**. **Pero solo en plan Pro o superior**: *"With a Pro workspace plan or higher, admins can export audit logs... Render retains at least the last 90 days of audit log events... Retention does not begin until you upgrade to an eligible plan."* — https://render.com/docs/audit-logs.md . En un workspace gratuito (Hobby) **no hay export de audit log**, por lo que el cliente no puede acreditar por sí mismo la fecha del borrado: solo Render puede decirlo.

### 5.2 CLI — no existe comando de dump

Referencia oficial completa: **https://render.com/docs/cli-reference.md** (guía: https://render.com/docs/cli.md)

Comandos del grupo `pg` que existen: `pg create`, `pg delete`, `pg get`, `pg list`, `pg resume`, `pg suspend`, `pg update`. Comandos de primer nivel relacionados: `render psql` (abre sesión psql) y `render pgcli`.

**No existe `render db dump`, `render pg dump`, `render pg export` ni ningún equivalente.** En la referencia oficial completa la palabra "dump" aparece **0 veces**. En consecuencia: **no hay ninguna vía de autoservicio (dashboard, API o CLI) para volcar una base eliminada**. Además, aunque existiera, `render psql` y `render pgcli` requieren una instancia viva a la que conectarse.

### 5.3 Export manual que Render sí documenta (para el futuro)

> `pg_dump --dbname=<external_database_url> -n public --no-owner > backup.sql`
>
> — https://render.com/docs/postgresql-backups.md (sección "Exporting with pg_dump")

Y la guía oficial de automatización:

> "Render continually backs up all paid Render Postgres instances to provide point-in-time recovery. **For additional control, you can create a cron job that periodically backs up your data to Amazon S3.**" — https://render.com/docs/backup-postgresql-to-s3.md (ejemplo oficial: https://github.com/render-examples/postgres-s3-backups)

---

## 6. SOLICITUDES DE SOPORTE LISTAS PARA ENVIAR

> **Nota operativa:** enviar primero la versión **inglesa** (soporte de Render es de EE.UU.). Si no hay respuesta en 48 h, reenviar en **francés** y abrir un ticket nuevo desde el dashboard. Adjuntar: capturas del 503 con la cabecera `x-render-routing: suspend`, el historial de "Connection refused"/timeout al puerto 5432, y el ID `dpg-db503sbrjlhs73bugiv0-a`. **No incluir credenciales** de la base ni cadenas de conexión.

### 6.1 ENGLISH

> **Subject:** URGENT — Deleted Render Postgres instance, request for definitive recovery answer (DB id dpg-db503sbrljhs73bugiv0-a)
>
> Hello Render Support,
>
> I need a **definitive yes or no** answer on whether the data of one of our Render Postgres instances can be recovered. This is a production factory ERP system, so please treat it as urgent.
>
> **Details of the instance**
> - Service name: `sahel-erp`
> - Database instance id: `dpg-db503sbrljhs73bugiv0-a`
> - Compute plan: Free
> - Created: approximately October 2026
> - Confirmed alive: on **2026-10-18** I ran a successful query against it and received correct results.
> - Deleted: apparently around **November 2026** (we did not delete it manually — it appears to have been removed automatically after the free-tier expiry).
> - Current state: the database no longer exists (no DNS, no TCP 5432, no PostgreSQL protocol response), and the `sahel-erp` web service now returns **HTTP 503** with the header `x-render-routing: suspend`.
>
> **Business impact**
> This instance stores the production data of **Sahel ERP**, an ERP for a manufacturing plant in Mali. It contains **inventory/stock data, production and stock-movement records, and accounting data** (customers, suppliers, invoices, payments, accounting entries). Losing it means the plant has no reliable stock ledger and no reliable accounting records, and the business cannot close its books or properly serve its customers. This data exists nowhere else in a complete, reliable form.
>
> **My questions**
> 1. **Does any backup, snapshot, logical export, WAL archive or point-in-time-recovery data exist for the instance `dpg-db503sbrjlhs73bugiv0-a`?** Please answer yes or no. I understand the documentation says free-tier databases do not support backups and that Render does not retain backups or snapshots of a deleted instance, but I need your confirmation for this specific instance, and whether any internal retention or recovery point still exists for it.
> 2. **Can your support team restore this database instance** (or any part of its data) to a new instance? Please answer yes or no, and if yes, tell me exactly what you need from me and how long it would take.
> 3. If no recovery is possible, please confirm this in writing, including the **exact date and reason** on which the instance `dpg-db503sbrjlhs73bugiv0-a` was deleted, and whether it was deleted automatically after the free-tier 30-day expiry and 14-day grace period, as described in the "Deploy for Free" documentation.
> 4. Separately: the `sahel-erp` web service returns 503 `x-render-routing: suspend`. Can you confirm the reason for that suspension, and whether the account can be reactivated (e.g. by adding a payment method or by the workspace plan), so that we can bring the service back up once the database situation is resolved?
> 5. Is there **any** account-side record of the deletion (audit log entry, `DeletePostgresEvent`, `expiresAt` timestamp) that you can share with me?
>
> I am ready to upgrade the workspace plan and/or the database compute plan immediately if that is required to preserve or restore anything, and I will grant a read-only API key or CLI token if that helps you investigate.
>
> Please treat this as urgent and give me a clear, actionable answer. Thank you very much.
>
> Kind regards,
> Sahel ERP (Mali) — [name], [role], [email], [phone/WhatsApp]

### 6.2 FRANÇAIS

> **Objet :** URGENT — Instance Render Postgres supprimée, demande de réponse définitive sur la récupérabilité (ID base dpg-db503sbrljhs73bugiv0-a)
>
> Bonjour Service Support Render,
>
> J'ai besoin d'une **réponse définitive (oui ou non)** sur la possibilité de récupérer les données d'une de nos instances Render Postgres. Il s'agit d'un ERP de production pour une usine, merci de traiter ce message comme urgent.
>
> **Détails de l'instance**
> - Nom du service : `sahel-erp`
> - Identifiant de la base : `dpg-db503sbrljhs73bugiv0-a`
> - Offre de calcul : Free (gratuit)
> - Créée : vers octobre 2026
> - Confirmée opérationnelle : le **2026-10-18**, j'ai exécuté une requête avec succès et obtenu des résultats corrects.
> - Supprimée : apparemment vers **novembre 2026** (nous ne l'avons pas supprimée manuellement ; elle semble avoir été supprimée automatiquement après l'expiration du niveau gratuit).
> - État actuel : la base n'existe plus (pas de résolution DNS, pas de TCP 5432, aucune réponse du protocole PostgreSQL) et le service web `sahel-erp` renvoie désormais **HTTP 503** avec l'en-tête `x-render-routing: suspend`.
>
> **Impact métier**
> Cette instance contient les données de production de **Sahel ERP**, un ERP destiné à une usine de manufacture au Mali : **données de stock et d'inventaire, mouvements de stock et de production, et données comptables** (clients, fournisseurs, factures, règlements, écritures comptables). La perte de ces données signifie que l'usine n'a plus d'inventaire fiable ni d'écritures comptables fiables : l'entreprise ne peut plus clôturer sa comptabilité ni servir correctement ses clients. Ces données n'existent nulle part ailleurs sous une forme complète et fiable.
>
> **Mes questions**
> 1. **Existe-t-il une quelconque sauvegarde, snapshot, export logique, archive WAL ou donnée de récupération à un instant donné (point-in-time recovery) pour l'instance `dpg-db503sbrljhs73bugiv0-a` ?** Merci de répondre par oui ou non. Je comprends que la documentation indique que les bases gratuites ne bénéficient d'aucune sauvegarde et que Render ne conserve ni sauvegarde ni snapshot d'une instance supprimée, mais je veux votre confirmation pour cette instance précise, ainsi que toute rétention interne restante.
> 2. **Votre équipe support peut-elle restaurer cette instance de base de données** (ou une partie de ses données) sur une nouvelle instance ? Merci de répondre par oui ou non ; si oui, indiquez-moi exactement ce dont vous avez besoin de ma part et le délai nécessaire.
> 3. Si aucune récupération n'est possible, merci de me le confirmer par écrit, en précisant **la date exacte et le motif** de suppression de l'instance `dpg-db503sbrljhs73bugiv0-a`, et si elle a été supprimée automatiquement après l'expiration de 30 jours et le délai de grâce de 14 jours du niveau gratuit, comme décrit dans la documentation « Deploy for Free ».
> 4. Par ailleurs : le service web `sahel-erp` renvoie 503 `x-render-routing: suspend`. Pouvez-vous confirmer la raison de cette suspension et si le compte peut être réactivé (par exemple en ajoutant un moyen de paiement ou en changeant de plan de workspace), afin que nous puissions relancer le service une fois la situation de la base réglée ?
> 5. Existe-t-il dans le compte une **trace** de la suppression (entrée de journal d'audit, `DeletePostgresEvent`, horodatage `expiresAt`) que vous puissiez me transmettre ?
>
> Je suis prêt à mettre à niveau le plan du workspace et/ou le plan de calcul de la base immédiatement si cela est nécessaire pour préserver ou restaurer quoi que ce soit, et je peux fournir une clé API en lecture seule ou un jeton CLI pour faciliter votre investigation.
>
> Merci de traiter ce message comme urgent et de me donner une réponse claire et actionnable. Merci d'avance.
>
> Cordialement,
> Sahel ERP (Mali) — [nom], [fonction], [e-mail], [téléphone/WhatsApp]

---

## 7. QUÉ HACER PARA QUE NO VUELVA A PASAR (recomendaciones oficiales de Render)

### 7.1 Lo que Render recomienda explícitamente

1. **No usar el plan gratuito para datos de producción.** Render lo dice de forma directa: *"Do not use them for production applications"* sobre las instancias gratuitas, y en el glosario oficial la base gratuita se describe como un servicio para "testing out a new technology, working on a hobby project, or previewing Render's developer experience". — https://render.com/docs/free.md
2. **Subir la base a un plan de pago antes de que expire** (esta es la acción que, si se hubiera hecho, habría salvado los datos). *"You can upgrade to a paid instance at any time to keep your data."* — https://render.com/docs/free.md
3. **Activar PITR con plan de pago** (ventana Hobby 3 días, Pro+ 7 días). — https://render.com/docs/postgresql-backups.md y https://render.com/pricing
4. **Hacer exports lógicos periódicos y descargarlos.** *"Make sure to download any necessary backups before deleting your database."* — https://render.com/docs/postgresql-creating-connecting.md ; ventana de retención de exports: 7 días — https://render.com/docs/postgresql-backups.md
5. **Automatizar los respaldos con un cron job + `pg_dump`** (la guía oficial): *"For additional control, you can create a cron job that periodically backs up your data to Amazon S3."* — https://render.com/docs/backup-postgresql-to-s3.md (repositorio oficial de ejemplo: https://github.com/render-examples/postgres-s3-backups). La propia guía de backups enlaza esta misma opción: *"This guide walks through creating a cron job that uploads SQL backups from `pg_dump` to S3."* — https://render.com/docs/postgresql-backups.md
6. **En el plan gratuito, la única forma de backup es `pg_dump` manual o externo**, porque no hay exports ni PITR: *"Use the `pg_dump` utility from your local machine"* — https://render.com/docs/postgresql-backups.md
7. **Suspender la eliminación es imposible; hay que tener una copia fuera de Render.** Render asume el control de datos en sus servidores: *"All data on Render's servers are subject to deletion, alteration or transfer."* — https://render.com/terms

### 7.2 Aplicación concreta a Sahel ERP

- **Ya se implementa el patrón correcto**: el cron job con `pg_dump` es exactamente lo que Render documenta como recomendado (en la guía oficial a Amazon S3). Lo que falta es (a) **destino fuera de Render** (S3 u otro almacenamiento externo, nunca solo dentro de Render), (b) **política de retención** (p. ej. 30 días diarios + 12 mensuales) y (c) **verificación periódica de que el backup se puede restaurar** (no basta con que el cron job termine en verde).
- **Réplica fuera de Render**: mantener una réplica PostgreSQL local (el proyecto ya tiene `.pgdata/`) y promoverla si Render vuelve a perder la base. Un backup que vive en el mismo proveedor que el original no es un backup.
- **Subir la base de producción a un plan de pago** o, alternativamente, **migrar la base de producción fuera de Render** (PostgreSQL gestionado propio en África/Europa) y dejar Render solo para el frontend. El documento oficial de "Deploy for Free" deja claro que el nivel gratuito no es apto para producción: https://render.com/docs/free.md
- **Monitorear el aviso de expiración**: Render avisa por email al acercarse la expiración y al acercarse el fin del período de gracia (https://render.com/docs/free.md). Comprobar si esos correos llegaron a la bandeja del cliente; si no llegaron, configurar alertas propias (p. ej. un cron que consulte `expiresAt` vía API, o un recordatorio en calendario a los 25 días de la creación).
- **Apuntar en un registro propio el id de la base y su fecha de creación** (`dpg-db503sbrjlhs73bugiv0-a`, 2026-10) para calcular la ventana de 30+14 días sin depender de la memoria.
- **Mejorar la observabilidad del servicio**: el 503 `x-render-routing: suspend` solo se detecta si se vigila el endpoint; añadir un monitor externo que alerte cuando el servicio no responda 200, de modo que una suspensión se detecte en horas y no en semanas.

---

## 8. ÍNDICE DE FUENTES (todas consultadas y descargadas con éxito el 2026-12-12)

| # | URL | Qué aporta |
| --- | --- | --- |
| 1 | https://render.com/docs/free.md | Expiración 30 días, gracia 14 días, borrado con los datos, sin backups en plan gratuito, suspensión de servicios gratuitos |
| 2 | https://render.com/docs/postgresql-backups.md | PITR solo en plan de pago, ventanas 3/7 días, exports lógicos 7 días (no en gratuito), pg_dump, recomendación de cron a S3, "Need to recover lost data? Start here" |
| 3 | https://render.com/docs/postgresql-creating-connecting.md | **"Render does not retain backups or snapshots of a deleted database instance!"** |
| 4 | https://render.com/docs/backup-postgresql-to-s3.md | Guía oficial de cron job + pg_dump + S3 (ejemplo render-examples/postgres-s3-backups) |
| 5 | https://render.com/docs/audit-logs.md | Eventos `DeletePostgresEvent` / `SuspendPostgresEvent`; export solo en plan Pro+ (no en Hobby) |
| 6 | https://render.com/docs/community.md | Discord no es canal oficial; soporte vía dashboard; devrel@render.com |
| 7 | https://render.com/docs/faq.md | Referencia oficial al alcance del equipo de soporte |
| 7b | https://render.com/docs/troubleshooting-deploys.md | Sección "When to contact support" enlazada por el FAQ oficial |
| 8 | https://render.com/docs/cli.md | Comandos de CLI de alto nivel (`render psql`, `render pgcli`) |
| 9 | https://render.com/docs/cli-reference.md | Referencia completa: comandos `pg` existentes; **cero** comandos de dump/export |
| 10 | https://render.com/docs/api.md | Autenticación por API key, enlace a la referencia OpenAPI |
| 11 | https://api-docs.render.com/openapi/render-public-api-1.json | `DELETE /postgres/{id}` irreversible; enum `databaseStatus` sin "deleted"; sin `includeDeleted`; `expiresAt`; `support@render.com` |
| 12 | https://render.com/pricing | Ventana de PITR por plan (3 días Hobby / 7 días Pro+) |
| 13 | https://render.com/docs/disks.md | Snapshots de disco (7 días) y su exclusión expresa para bases de datos |
| 14 | https://render.com/docs/notifications.md | Tabla de notificaciones soportadas (no incluye expiración de BD); solicitud de funciones |
| 14b | https://render.com/docs/webhooks.md | Eventos de plataforma de Render Postgres (`postgres_pitr_checkpoint_*`, `postgres_wal_archive_failed`, `postgres_backup_*`); webhooks requieren plan Pro+; no existe evento de borrado de base |
| 15 | https://render.com/terms | "as is", limitación de responsabilidad, datos sujetos a eliminación, responsabilidad del cliente en continuidad |
| 16 | https://status.render.com | Sin incidentes desde el 28-11-2026 a la fecha del informe |
| 17 | https://render.com/llms.txt y https://render.com/llms-full.txt | Corpus documental oficial completo (usado para localizar y confirmar cada cita) |

**No verificado** (se declara explícitamente porque no se ha podido confirmar en fuente oficial):

1. Que Render tenga alguna retención interna no publicada de una instancia eliminada (la documentación afirma lo contrario).
2. Que Render aplique una excepción goodwill o una compensación: **no verificado**.
3. SLA / compromiso de tiempo de respuesta del soporte para workspaces Hobby: **no verificado**.
4. Si el cliente recibió los correos de aviso de expiración: **no verificado** (comprobable en la bandeja de correo del titular de la cuenta).
5. Si la suspensión 503 del servicio web tiene la misma causa que el borrado de la base: **no verificado** (consultable en el mismo ticket).
6. Existencia histórica de un comando no documentado tipo `render db dump`: **no verificado**; la referencia oficial actual no lo incluye.
