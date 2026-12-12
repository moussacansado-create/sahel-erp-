/**
 * Instalar la base de datos, desde la línea de órdenes.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * PARA QUÉ ESTE FICHERO
 *
 * instalarBase() es lo que el arranque llama cuando el servicio levanta.
 * Pero hay un momento en el que conviene hacerlo ANTES de levantar nada:
 * antes de un despliegue.
 *
 * Si el arranque es el único que migra, el orden es: Render levanta la
 * versión nueva, la nueva migra, y mientras tanto la versión vieja sigue
 * Atendiendo tráfico. Hay una ventana en la que dos versiones del código
 * están contra el mismo esquema, una de ellas la vieja.
 *
 * Con este comando el esquema se actualiza antes de que arranque nadie, y si
 * la migración falla, el despliegue se detiene y la versión anterior sigue en
 * pie sirviendo con el esquema viejo. Que es lo que se quiere.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * SIRVE PARA POSTGRESQL Y PARA PGLITE
 *
 * No dice PGlite en ninguna parte: usa la misma puerta que el resto de la
 * aplicación (DATABASE_URL presente, PostgreSQL de verdad; ausente, PGlite
 * local). El mismo código para los dos, que es el punto.
 *
 * USO
 *   node server/src/db/cli-instalar.js
 */

import { instalarBase, realinearSecuencias } from './instalar.js'
import { closeDb } from './client.js'

try {
  console.log('▸ instalando la base de datos…')
  const resultado = await instalarBase({ silencioso: false })
  console.log(
    `  ✓ ${resultado.parada1.aplicadas.length} + ${resultado.parada2.aplicadas.length} migraciones aplicadas`,
  )

  // Las secuencias desfasadas hacen que la primera escritura de cada tabla
  // choque con un Ya existe un registro con esos datos que no dice la
  // verdad. Se realinean después de migrar, nunca antes.
  const seqs = await realinearSecuencias()
  console.log(`  ✓ ${seqs} secuencias realineadas`)

  await closeDb()
  process.exit(0)
} catch (e) {
  console.error(`  ✗ ${e.message}`)
  await closeDb().catch(() => {})
  process.exit(1)
}