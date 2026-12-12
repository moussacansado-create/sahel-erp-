/**
 * Cliente de base de datos.
 *
 * Una sola puerta de entrada a PostgreSQL. Ningún módulo abre su propia
 * conexión: así el pool, los timeouts y la instrumentación son los mismos en
 * todas partes.
 *
 * La app se conecta a:
 *   - PGlite (PostgreSQL compilado a WASM) en desarrollo y en las pruebas
 *   - Un PostgreSQL normal en producción
 *
 * La diferencia está solo en el driver; el SQL es idéntico, que es el punto.
 */

import os from 'node:os'
import path from 'node:path'

let db = null

/**
 * La conexión se abre UNA VEZ, aunque dos llamadas lleguen a la vez.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ NO BASTABA CON «SI EXISTE, DEVUELVE»
 *
 * Abrir la base es una operación lenta: con PGlite hay que arrancar un
 * PostgreSQL compilado a WebAssembly, y con el pool de «pg» hay que resolver
 * la conexión. Tarda.
 *
 * Y mientras tarda, `db` sigue siendo null. Si dos cosas piden la base en ese
 * hueco —el instalador y el sondeo de sincronización, por ejemplo— las dos ven
 * «no hay conexión» y las dos crean la suya.
 *
 * Con PostgreSQL de verdad eso no corrompe nada: son dos pools, y el segundo
 * se queda ahí hasta que se cierre el último. Con PGlite SÍ corrompe: dos
 * servidores PostgreSQL sobre la misma carpeta se pisan el catálogo el uno al
 * otro. Una crea la tabla y la otra no la ve; la siguiente consulta dice
 * «relation "schema_migrations" does not exist» y no hay forma de saber por
 * qué. Pasaba de verdad, y era la causa de que la suite se cayera una vez sí y
 * otra no.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ SE GUARDA LA PROMESA Y NO EL RESULTADO
 *
 * Porque lo que hay que compartir es la APERTURA, no el resultado ya
 * calculado. Guardando la promesa, el segundo que llega espera al primero en
 * vez de abrir su propia conexión.
 *
 * Y si la apertura falla, la promesa se tira y el siguiente que llame lo
 * intenta otra vez: una base caída al empezar no deja el sistema con una
 * conexión rota para siempre.
 */
let dbAbriendo = null

/** Devuelve la conexión, creándola la primera vez. */
export async function getDb() {
  if (db) return db

  // Una sola apertura para todos los que llegan a la vez.
  if (!dbAbriendo) {
    dbAbriendo = (async () => {
      const url = process.env.DATABASE_URL
      if (url) {
        const { Pool, types } = await import('pg')

        // LOS ENTEROS GRANDES VIENEN COMO TEXTO, Y ESO NO SE VE EN LAS PRUEBAS
        //
        // node-postgres devuelve los `bigint` (int8) como TEXTO, y un
        // `COUNT(*)` es un bigint. Con PGlite salen como numero.
        //
        // La diferencia no se ve en las pruebas -que se ejecutan con PGlite- y
        // sale en produccion: la API contestaria el numero de cobros como
        // texto en vez de como numero, y cualquier comparacion con `=== 0`
        // dejaria de funcionar sin avisar.
        //
        // Se arregla aqui, y no en cada consulta, para que el motor se
        // comporte IGUAL en las pruebas y en produccion. Un COUNT o una suma
        // de enteros no pasa de 2^53 en la vida real de una fabrica.
        //
        // EL DINERO NO SE TOCA. `numeric` se sigue leyendo como texto, que es
        // lo que espera el codigo (`Number(importe)`) y lo que hace falta para
        // no perder decimales.
        types.setTypeParser(20, (v) => (v === null ? null : Number(v)))

        const pool = new Pool({
          connectionString: url,
          ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
          max: Number(process.env.DATABASE_POOL_MAX || 10),
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 10_000,
        })

        // EL POOL AVISA, EL PROCESO NO SE TIRA
        //
        // node-postgres emite un evento 'error' cuando una conexión se cae: que la
        // base se reinicie, que haya mantenimiento, que se caiga la red un
        // momento. Sin un manejador, ese evento se convierte en una excepción sin
        // capturar, y Node tira el proceso entero.
        //
        // Traducido al bahasa del día a día: el día que Render reiniciase
        // PostgreSQL por mantenimiento —o que la base se cayese un segundo— el ERP
        // se caía entero. No porque el código estuviera mal, sino porque nadie
        // escuchaba el aviso.
        //
        // El pool YA se encarga: aparta esa conexión y abre otra cuando hace
        // falta. Lo único que hay que hacer es no morir por un aviso.
        //
        // Y se dice en voz alta, porque un aviso que solo existe en el log es un
        // aviso que nadie lee: en la salud la base aparecerá como «no contesta»
        // y el vigilante avisará por su cuenta.
        pool.on('error', (err) => {
          console.error(`AVISO: se ha perdido una conexión con la base de datos: ${err.message}`)
        })
        return pool
      }
      const { PGlite } = await import('@electric-sql/pglite')
      return PGlite.create({ dataDir: carpetaPGlite() })
    })()
  }

  try {
    db = await dbAbriendo
  } finally {
    // La apertura ya no está en curso: el siguiente que llame usa `db`.
    // Si falló, `db` sigue a null y el siguiente lo intenta de nuevo.
    dbAbriendo = null
  }
  return db
}

/**
 * Donde esta la base de PGlite cuando nadie lo dice.
 *
 * En DESARROLLO, la carpeta del proyecto ('./.pgdata'), para que los datos
 * sobrevivan a un reinicio del proceso.
 *
 * En PRUEBAS, una carpeta PROPIA de cada proceso, en el disco local. La del
 * repositorio puede estar en un NFS sin bloqueo, y LevelDB -que es donde
 * PGlite guarda la base- se corrompe sin avisar; y ademas la comparten
 * varios procesos, que se pisan la base unos a otros.
 */
function carpetaPGlite() {
  if (process.env.PGLITE_DIR) return process.env.PGLITE_DIR
  if (process.env.NODE_ENV === 'test') {
    return path.join(os.tmpdir(), 'sahel-prueba-' + process.pid)
  }
  return './.pgdata'
}

/** Cierra la conexión. Se usa al apagar y entre pruebas. */
export async function closeDb() {
  // Si hay una conexión abriéndose, se espera a que termine. Si no, el cierre
  // se iría por delante y dejaría una conexión nueva sin cerrar.
  if (dbAbriendo) await dbAbriendo.catch(() => { /* da igual */ })
  if (!db) return
  const c = db
  db = null
  if (typeof c.end === 'function') await c.end()
  else if (typeof c.close === 'function') await c.close()
}

/**
 * Consulta que devuelve filas.
 * @param {string} text  SQL CON PARAMETROS ($1, $2...). Nunca valores pegados.
 * @param {Array}  params
 */
export async function query(text, params = []) {
  const c = await getDb()
  const r = await c.query(text, params)
  return r.rows
}

/** Consulta que devuelve una sola fila, o undefined. */
export async function one(text, params = []) {
  const rows = await query(text, params)
  return rows[0]
}

/** Consulta que devuelve un escalar. */
export async function scalar(text, params = []) {
  const r = await one(text, params)
  if (!r) return undefined
  return Object.values(r)[0]
}

/**
 * Ejecuta SQL sin parámetros. Para DDL y scripts de migración.
 * En PGlite el canal simple admite varias sentencias; en pg hay que envueltas
 * en una transacción.
 */
export async function exec(text) {
  const c = await getDb()
  if (esPglite(c)) return c.exec(text)
  const client = await c.connect()
  try {
    await client.query('BEGIN')
    await client.query(text)
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/**
 * Ejecuta una función dentro de una transacción.
 *
 * ESTA ES LA ÚNICA FORMA DE ESCRIBIR EN LA BASE DE DATOS. Si la función lanza,
 * se hace ROLLBACK completo. Es lo que garantiza que no queden operaciones a
 * medias: un lote de producto sin su consumo, un pedido sin su reserva, una
 * entrega que descontó a medias.
 *
 * Las transacciones NO se anidan: se pasa el cliente a las funciones internas
 * para que compartan la misma conexión y el mismo contexto.
 *
 * @param {(tx: {query: Function, one: Function, exec: Function}) => Promise<any>} fn
 */
export async function transaction(fn) {
  const c = await getDb()
  if (esPglite(c)) {
    return c.transaction(async (tx) => fn(wrap(tx)))
  }
  const client = await c.connect()
  try {
    await client.query('BEGIN')
    const r = await fn(wrap(client))
    await client.query('COMMIT')
    return r
  } catch (e) {
    try { await client.query('ROLLBACK') } catch { /* la conexión ya está caída */ }
    throw e
  } finally {
    client.release()
  }
}

/** Normaliza el cliente de la transacción a la misma interfaz que el pool. */
function wrap(client) {
  return {
    query: async (text, params) => (await client.query(text, params)).rows,
    one: async (text, params) => (await client.query(text, params)).rows[0],
    exec: async (text) => { await client.query(text) },
    execScript: async (text) => {
      // Varios sentencias seguidas: el protocolo de PostgreSQL no lo admite en
      // una consulta preparada, así que se usa el canal simple.
      if (typeof client.exec === 'function') return client.exec(text)
      return client.query(text)
    },
  }
}

/**
 * ¿Es PGlite o un Pool de pg?
 * Se detecta por capacidades, no por el nombre de la clase: el bundle está
 * minificado y `constructor.name` no es fiable.
 */
function esPglite(c) {
  return typeof c.exec === 'function' && typeof c.transaction === 'function'
}
