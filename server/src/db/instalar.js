/**
 * El arranque de una base desde cero.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTO EXISTE
 *
 * Las migraciones se aplican en orden de fichero. La 035 borra las localidades
 * y, al hacerlo, comprueba que siguen ahí ≥12 zonas, 9 regiones y AL MENOS UN
 * COMERCIAL. Es un guardián bueno: avisa si el borrado se ha comido de más.
 *
 * El problema es que la semilla —la que crea el comercial— se ejecutaba
 * DESPUÉS de todas las migraciones. El guardián miraba antes de que existiera
 * nadie y abortaba, y como el fallo tumba el WASM de PGlite entero, tiraba
 * también todas las pruebas: cada una levanta su base y muere en el mismo
 * sitio.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ NO SE TOCA LA MIGRACIÓN
 *
 * Porque está aplicada, y el migrador comprueba el checksum: si el fichero
 * cambia, se niega a arrancar. Editar la historia no es arreglarla.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * LA SOLUCIÓN
 *
 * Meter la semilla EN MEDIO, que es donde le toca:
 *
 *     1ª pasada   migraciones hasta la 035 (sin ella)
 *     semilla     roles, permisos, y un comercial de arranque
 *     2ª pasada   el resto, incluido el guardián, que ya tiene qué mirar
 *
 * Las dos pasadas son idempotentes: repetir la instalación no duplica nada,
 * porque `migrar()` solo aplica lo que falta y la semilla solo crea el
 * comercial si la base está vacía.
 *
 * Para el que lea esto dentro de seis meses: no es un rodeo. Es que la
 * semilla tiene que estar donde está el guardián, no al final.
 */

import { migrar } from './migrador.js'
import { sembrar, sembrarComercialInicial } from './semillas.js'

/** El guardián. Hasta aquí se llega con la semilla ya puesta. */
export const GUARDIAN_LOCALIDADES = '035_sin_localidades'

/**
 * Deja la base lista para trabajar: migrada y sembrada.
 *
 * @param {{silencioso?: boolean}} opciones
 * @returns {Promise<{parada1: object, sembrados: object, comercial: object, parada2: object}>}
 */
/**
 * LA LISTA DE ACCIONES, PUESTA DE ACUERDO CON LA BASE
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * EL PROBLEMA QUE ESTO ARREGLA
 *
 * El código declara siete acciones en `ACCIONES` (view, create, edit, delete,
 * approve, export, manage) y la semilla inserta la matriz módulo × acción
 * completa. Pero la base tenía un CHECK con las SEIS primeras: `manage` se
 * añadió después, en la migración 078.
 *
 * Y aquí está el nudo: el instalador siembra EN MEDIO de las migraciones, entre
 * la 034 y la 035, porque el guardián de la 035 necesita que ya exista un
 * comercial. En ese punto la 078 todavía no se ha aplicado, y el CHECK sigue
 * siendo el de seis acciones.
 *
 * El resultado: al montar una base de CERO, la semilla inserta
 * ('dashboard','manage') y PostgreSQL contesta:
 *
 *     new row for relation "permissions" violates check constraint
 *     "permissions_action_check"
 *
 * O sea: una base nueva NO SE PUEDE MONTAR. En la base de producción no se
 * notó, porque llevaba la 078 aplicada desde antes de que la semilla metiera
 * 'manage'; ahí el CHECK ya era el bueno. Solo falla al partir de cero.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ NO SE TOCA LA MIGRACIÓN 078
 *
 * Porque las migraciones aplicadas son inmutables y el migrador comprueba el
 * checksum: si alguien edita una ya aplicada, se niega a arrancar. Editar la
 * historia no es arreglarla. Y aunque la 078 no estuviera aplicada en ninguna
 * base, seguiría siendo el sitio equivocado: el problema no es qué dice la
 * 078, es que la semilla y el CHECK tienen que estar de acuerdo CUANDO CORRE
 * LA SEMILLA, y el orden de las migraciones no deja_choice.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTO Y NO CADA COSA EN SU SITIO
 *
 * El propio `permisos.js` dice, con muy buenas letras:
 *
 *     «La mitad de la garantía vive en la base y la otra en esta lista, y por
 *     eso tienen que coincidir. Un permiso que solo está en un sitio no
 *     existe.»
 *
 * Esto es exactamente lo mismo, del otro lado: el CHECK es la mitad de la
 * garantía que vive en la base, y la lista del código es la otra mitad. Que
 * coincidan es un trabajo de arranque, no una casualidad.
 *
 * Es idempotente, no destruye nada y no toca datos: si el CHECK ya admite
 * todas las acciones, no hace nada. En cualquier base donde la 078 ya se
 * aplicó —incluida la de producción— esto es un no-op.
 */
export async function asegurarAccionesPermiso() {
  const { one, exec } = await import('./client.js')
  const { ACCIONES } = await import('../security/permisos.js')

  const fila = await one(
    `SELECT pg_get_constraintdef(oid) AS def
       FROM pg_constraint
      WHERE conrelid = 'permissions'::regclass
        AND conname = 'permissions_action_check'`,
  )

  const definicion = fila?.def || ''
  // Las acciones que el CHECK admite HOY, leídas de su propia definición.
  const admitidas = new Set([...definicion.matchAll(/'([^']*)'/g)].map((m) => m[1]))
  const faltan = ACCIONES.filter((a) => !admitidas.has(a))

  if (!faltan.length) {
    return { cambiada: false, admitidas: [...admitidas], agregadas: [] }
  }

  // La lista sale del propio código, no de fuera: se filtra igual de todas
  // formas, para que un valor inesperado no acabe en un DDL.
  const lista = ACCIONES
    .filter((a) => /^[a-z_]+$/.test(a))
    .map((a) => `'${a}'`)
    .join(', ')
  if (!lista) throw new Error('No hay acciones de permiso válidas declaradas')

  await exec(`
    ALTER TABLE permissions DROP CONSTRAINT IF EXISTS permissions_action_check;
    ALTER TABLE permissions ADD CONSTRAINT permissions_action_check
      CHECK (action IN (${lista}));
  `)

  return { cambiada: true, admitidas: [...admitidas], agregadas: faltan }
}

export async function instalarBase({ silencioso = false } = {}) {
  // 1ª pasada: todo lo que hay antes del guardián.
  const parada1 = await migrar({ silencioso, hasta: GUARDIAN_LOCALIDADES })

  // El CHECK de `permissions.action` y la lista de acciones del código tienen
  // que estar de acuerdo ANTES de sembrar: la semilla inserta la matriz
  // completa, y si el CHECK todavía no admite 'manage' la base no se monta.
  // En una base con la 078 aplicada esto no hace nada.
  const acciones = await asegurarAccionesPermiso()
  if (!silencioso && acciones.cambiada) {
    console.log(`  → CHECK de permisos ampliado con: ${acciones.agregadas.join(', ')}`)
  }

  // La semilla, aquí, donde el guardián la va a pedir.
  await sembrar()
  const comercial = await sembrarComercialInicial()

  // 2ª pasada: el guardián y todo lo que viene detrás.
  const parada2 = await migrar({ silencioso })

  if (!silencioso) {
    console.log(
      `  → instalador: ${parada1.aplicadas.length} + ${parada2.aplicadas.length} migraciones, ` +
      `comercial de arranque ${comercial.creada ? 'creado' : 'ya estaba'}`,
    )
  }
  return { parada1, comercial, parada2 }
}

/**
 * Realinea TODAS las secuencias con el máximo real de su tabla.
 *
 * Por qué está aquí y no en un script aparte, y por qué es un método que hay
 * que dejar hecho de verdad:
 *
 * Una SERIAL que se queda atrás choca al insertar, y el error que devuelve
 * PostgreSQL es 23505 «Ya existe un registro con esos datos». Un mensaje que
 * miente: no hay ningún duplicado. Lo que pasa es que la secuencia quiere
 * entregar un `id` que ya existe, y el alta de un comercial o de un cliente
 * revienta con un 409 que no dice nada de qué choca ni dónde.
 *
 * Las secuencias se desincronizan solas: cada transacción que se deshace
 * (una alta que falla más tarde, un seed interrumpido, un despliegue a
 * medias) gasta números que nunca llegan a la tabla. Con veinte o treinta
 * fallos acumulados la secuencia va tan por detrás que TODO alta choca, y
 * desde fuera parece que la base está llena o corrupta cuando lo único que
 * pasa es que el contador quedó desfasado.
 *
 * Es idempotente y no toca datos: solo mueve el contador hasta «mayor id
 * existente + 1». Una tabla vacía se deja en 1. Es la misma operación que
 * hace el restaurador al reponer un volcado, y aquí también, porque el síntoma es
 * idéntico y la causa también.
 */
export async function realinearSecuencias() {
  const { query } = await import('./client.js')
  //
  // POR QUÉ NO SE USA `information_schema` PARA ESTO
  //
  // `pg_get_serial_sequence('schema_migrations', 'id')` **lanza un error**
  // cuando la relación no tiene esa columna: no devuelve NULL, peta. Y
  // `schema_migrations` no tiene columna `id`.
  //
  // Con `information_schema` el instalador se caía con «column "id" of
  // relation "schema_migrations" does not exist», y de ahí salía con código
  // 1. Que es justo lo que para un despliegue: el `preDeployCommand` falla y
  // la versión nueva no llega a levantarse. Y no siempre: depende de cómo lo
  // planee PostgreSQL, así que podía pasar en unas bases y en otras no.
  //
  // La solución es que la función SÓLO se llame con una relación que TIENE
  // esa columna. Por eso se pregunta al catálogo (`pg_attribute`), y el nombre
  // de la columna se lo da esa misma consulta: la función nunca puede recibir
  // un nombre de columna que no existe.
  //
  const filas = await query(
    `SELECT c.relname AS tabla,
            (SELECT pg_get_serial_sequence(n.nspname || '.' || c.relname, a.attname)
               FROM pg_catalog.pg_attribute a
              WHERE a.attrelid = c.oid
                AND a.attname = 'id'
                AND a.attnum > 0
                AND NOT a.attisdropped
              LIMIT 1) AS sec
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                     WHERE a.attrelid = c.oid AND a.attname = 'id'
                       AND a.attnum > 0 AND NOT a.attisdropped)`)
  // Se recorre fila a fila en lugar de un único `setval` con subconsulta
  // por dos motivos: una tabla SIN secuencia propia (`id` no es serial) llega
  // con `sec` a NULL, y `setval(NULL, ...)` no es un error pero sí un aviso
  // silencioso; y una tabla VACÍA debe quedar con su contador en 1 para que el
  // primer id sea el 1, no el 2 (`setval(x, 1)` deja el próximo valor en 2,
  // `setval(x, 1, false)` lo deja en 1).
  let alineadas = 0
  for (const f of filas) {
    if (!f.sec) continue
    const tabla = String(f.tabla).replace(/"/g, '')
    const max = await query(`SELECT COALESCE(MAX(id), 0) AS m FROM "${tabla}"`)
    const maxId = Number(max?.[0]?.m ?? 0)
    if (maxId > 0) {
      await query(`SELECT setval($1, $2)`, [f.sec, maxId])
    } else {
      await query(`SELECT setval($1, 1, false)`, [f.sec])
    }
    alineadas += 1
  }
  return alineadas
}
