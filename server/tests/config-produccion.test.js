/**
 * EN PRODUCCIÓN, SIN BASE DE DATOS REAL, LA APLICACIÓN NO ARRANCA
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTA PRUEBA EXISTE
 *
 * La aplicación sabe trabajar con PGlite cuando no hay DATABASE_URL: una
 * base de datos metida en un fichero. Para las pruebas es lo que se quiere.
 *
 * En producción es una trampa. Si el servicio arranca sin DATABASE_URL, la web
 * responde, se puede entrar, se ven existencias... y todo está en un fichero
 * dentro del disco efímero del servicio. En el siguiente reinicio, o en el
 * siguiente despliegue, no queda nada: ni usuarios, ni existencias, ni
 * histórico. El síntoma sería desconcertante, porque la aplicación parecería
 * funcionar mientras pierde los datos.
 *
 * Por eso, en producción, la ausencia de DATABASE_URL ABORTA el arranque.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * CÓMO SE COMPRUEBA
 *
 * La configuración se lee al importar el módulo, y el fallo es un
 * `throw`. Así que la prueba lanza el proceso de verdad, con el entorno que
 * se quiere probar, y mira cómo termina: no hay simulacros.
 */

import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const aqui = path.dirname(fileURLToPath(import.meta.url))
const CONFIG = path.join(aqui, '..', 'src', 'config', 'index.js')
const JWT_LARGO = 'clave-de-pruebas-config-suficientemente-larga-1234567890'

let ok = 0
let fallos = 0

function seccion(titulo) {
  console.log('')
  console.log('▸ ' + titulo)
}

function comprobar(nombre, condicion, detalle = '') {
  if (condicion) {
    ok++
    console.log('  ✅ ' + nombre)
  } else {
    fallos++
    console.log('  ❌ ' + nombre + (detalle ? ' — ' + detalle : ''))
  }
}

/** Arranca el módulo de configuración en un proceso hijo y mira cómo sale. */
function arrancar(entorno) {
  const r = spawnSync(
    process.execPath,
    ['-e', `import(${JSON.stringify(CONFIG)}).then(() => console.log('ARRANCADO')).catch(e => { console.error(e.message); process.exit(3) })`],
    {
      env: { PATH: process.env.PATH, ...entorno },
      encoding: 'utf8',
      timeout: 30000,
    },
  )
  return { codigo: r.status, salida: (r.stdout || '') + (r.stderr || '') }
}

console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log('  CLEANSahel ERP · CONFIGURACIÓN DE PRODUCCIÓN')
console.log('══════════════════════════════════════════════════════════════')

seccion('1. En producción, sin DATABASE_URL, el arranque se aborta')
const sinBase = arrancar({ NODE_ENV: 'production', JWT_SECRET: JWT_LARGO })
comprobar(
  'el proceso termina con error',
  sinBase.codigo !== 0,
  'código ' + sinBase.codigo,
)
comprobar(
  'se dice que falta DATABASE_URL',
  sinBase.salida.includes('DATABASE_URL'),
  sinBase.salida.slice(0, 200),
)

seccion('2. En producción, con DATABASE_URL, el arranque es normal')
const conBase = arrancar({
  NODE_ENV: 'production',
  JWT_SECRET: JWT_LARGO,
  DATABASE_URL: 'postgresql://sahel:clave@127.0.0.1:5432/sahel',
})
comprobar(
  'el proceso arranca',
  conBase.codigo === 0,
  conBase.salida.slice(0, 200),
)

seccion('3. En desarrollo, sin DATABASE_URL, se puede usar PGlite')
const enDesarrollo = arrancar({ NODE_ENV: 'development', JWT_SECRET: JWT_LARGO })
comprobar(
  'el proceso arranca',
  enDesarrollo.codigo === 0,
  enDesarrollo.salida.slice(0, 200),
)

seccion('4. Sin JWT_SECRET, el arranque se aborta en cualquier modo')
const sinJwt = arrancar({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://sahel:clave@127.0.0.1:5432/sahel' })
comprobar(
  'el proceso termina con error',
  sinJwt.codigo !== 0,
  'código ' + sinJwt.codigo,
)
comprobar(
  'se dice que falta JWT_SECRET',
  sinJwt.salida.includes('JWT_SECRET'),
  sinJwt.salida.slice(0, 200),
)

console.log('')
console.log('  ' + ok + ' correctas, ' + fallos + ' fallidas')
if (fallos) {
  console.error('  ✗ hay comprobaciones en rojo')
  process.exit(1)
}
console.log('  ✓ configuración de producción comprobada')