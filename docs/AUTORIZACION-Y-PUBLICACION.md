# AUTORIZACIÓN Y PUBLICACIÓN · Sahel ERP

## 1 · POR QUÉ EXISTE ESTE DOCUMENTO

Para dejar el ERP en pie en su URL de siempre hacen falta dos permisos que
solo puede conceder quien es dueño de las cuentas:

| # | Permiso | Para qué |
|---|---|---|
| 1 | **Acceso a la cuenta de Render** | Leer el estado real del servicio, la base y el motivo de la suspensión; crearla base de pago; poner las variables; reanudar y desplegar |
| 2 | **Escritura en el repositorio** | Subir los 34 commits que faltaban, que son los que arreglan el instalador, el FEFO y el rol de almacén |

Los dos se pueden conceder **sin copiar ninguna clave ni contraseña**:

- Render: el **CLI oficial** (v2.43.0, `github.com/render-oss/cli`) tiene un
  flujo de **autorización por dispositivo**. Imprime un código, se abre una
  página en el navegador, se aprueba, y el CLI recibe la credencial. No se
  escribe ningún secreto en ningún sitio: el chat, el repositorio y el panel
  quedan limpios, y la credencial se revoca desde el panel.
  La API de Render, en cambio, **solo acepta claves de API**: su documentación
  dice literalmente que «all requests to the Render API must authenticate
  using an API key». Por eso el camino con clave va al gestor de secretos y
  el camino sin clave va por el CLI.
- GitHub: una **clave de despliegue** (deploy key) SSH. Lo que se pega en el
  repositorio es la parte **pública**: sin la parte privada, que no sale de
  este entorno, esa línea no permite nada. Da permiso de escritura sobre
  ese único repositorio y nada más.

## 2 · LAS DOS ACCIONES

```
1) Render   →  https://dashboard.render.com/device-authorization/<CÓDIGO>
               (entrar con la cuenta y pulsar «Authorize»)

2) GitHub   →  https://github.com/moussacansado-create/sahel-erp-/settings/keys/new
               Title: «sahel-erp despliegue»
               Key:   ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHEBhtRaPmNCcvgGcLArZGIU82SNk4H5Ae1Px4sstRS2 sahel-erp-despliegue@mcode
               ☑ Allow write access
```

El código de Render caduca en unos 15 minutos: si se pasa, se pide uno nuevo
y sigue igual. El de GitHub no caduca.

## 3 · LO QUE PASA DESPUÉS, SIN INTERVENCIÓN HUMANA

```bash
bash infra/publicar-todo.sh
```

El guion hace, en este orden:

1. **GitHub**: sube los commits pendientes por SSH. Si el push falla, **para**:
   desplegar el código viejo contra el esquema nuevo dejaría el ERP roto.
2. **Estado real**: workspace, servicio (con su identificador y el motivo de la
   suspensión), bases de datos y blueprints.
3. **Blueprint con adopción** (`--existing-resources adopt`): se aplica el
   `render.yaml` al servicio **que ya existe**, de modo que la URL
   `sahel-erp.onrender.com` no cambia y no se crea un servicio duplicado. De
   paso se crea la tarea programada de la copia diaria, que la API por sí sola
   no permite crear.
4. **Base de datos**: `sahel-db` en plan de pago, PostgreSQL 16, disco de 5 GB,
   región de Oregón, solo accesible desde dentro de Render.
5. **Variables de entorno**: `DATABASE_URL` (la toma de la base, no escrita a
   mano), `JWT_SECRET` (la genera Render), `ADMIN_PASSWORD`, `ADMIN_EMAIL`,
   `ADMIN_NAME`, `NODE_ENV`, `DATABASE_SSL` y `CORS_ORIGINS`. El `PUT` de
   variables **reemplaza el conjunto entero**, así que se leen las previas y se
   mandan todas juntas (`infra/env-vars.jq`).
6. **Reanudar y desplegar**, y esperar a que `/api/health` conteste 200.
7. **Verificar**: salud, base, migraciones, inicio de sesión del administrador,
   una escritura y que los datos siguen ahí después de reiniciar el servicio
   (`infra/verificar-produccion.sh`).

## 4 · LO QUE SIGUE PENDIENTE DE LA CUENTA

| Pendiente | Por qué no lo hace el guion |
|---|---|
| Tarjeta en Render (Billing → Payment Methods) | El plan de pago y el disco de 5 GB no se contratan sin método de pago. El coste previsto es 7 $/mes (web) + 7,52 $/mes (base) = **14,52 $/mes** |
| `COPIA_S3_*` y `ALERTA_WEBHOOK` | Dónde se guarda la copia diaria fuera de Render. Sin ellos la copia se hace pero no se manda a ninguna parte, y el script lo dice en el log en vez de fingir |
| Datos reales de fábrica | Se cargan después de que la infraestructura esté comprobada. Está en `docs/PLAN-INICIALIZACION.md` |

La contraseña del administrador **no está en este documento**: se genera sola y
se guarda en el gestor de secretos (`ADMIN_PASSWORD`). Es la contraseña de
un solo uso: al entrar, la aplicación obliga a cambiarla.

## 5 · LO QUE NO SE HACE

- **Ningún borrado**: ni del servicio, ni de la base, ni de sus datos.
- **Ninguna base de datos simulada** para producción: la real, con disco.
- **Ninguna aplicación de reemplazo**: se adopta la que ya existe.
- **Ninguna URL nueva**.
- **Ninguna clave escrita en el chat, en los registros o en el repositorio**.