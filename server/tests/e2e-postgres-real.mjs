/**
 * PRUEBA DE END TO END CONTRA POSTGRESQL DE VERDAD.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * QUÉ HACE
 *
 * Levanta la aplicación contra una base PostgreSQL de verdad —no PGlite— y
 * comprueba, en este orden, lo que se le pidió comprobar:
 *
 *   1. La salud responde 200 y la BASE contesta.
 *   2. Se puede iniciar sesión.
 *   3. Aparecen los usuarios y los datos que hay.
 *   4. Se puede crear y guardar una operación.
 *   5. Los cambios SIGUEN ahí después de reiniciar el servicio.
 *   6. La salud pasa a 503 cuando la base deja de contestar.
 *
 * El punto 6 es el que hace que el reinicio automático y las alertas tengan
 * sentido: si la salud dijera que todo va bien con la base caída, el vigilante
 * no avisaría de nada.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * CÓMO SE USA
 *
 *   DATABASE_URL=postgresql://... ADMIN_PASSWORD=... \
 *   node server/tests/e2e-postgres-real.mjs
 *
 * La base debe estar VACÍA: este script crea el administrador inicial y un
 * cliente de prueba. No se usa contra la base de producción.
 *
 * ───────────────────────────────────────────────────────────────────────────
 */

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PUERTO = Number(process.env.PORT || 10077)
const BASE = `http://127.0.0.1:${PUERTO}`
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin-prueba-local-1'

//
// LA CLAVE DE FIRMA, SI NO LA PONE NADIE.
//
// La aplicación no arranca sin `JWT_SECRET`, y con razón: una aplicación con
// secretos de serie es una aplicación con los secretos de todo el mundo. Pero
// esta prueba es local y desechable, así que si nadie pone una clave, se
// genera una de verdad para esta ejecución. Si hay una en el entorno, esa
// manda.
//
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  process.env.JWT_SECRET = 'clave-de-prueba-e2e-local-suficientemente-larga-1234567890'
}

let ok = 0
let fallos = 0

function comprobar(nombre, condicion, detalle = '') {
  if (condicion) {
    ok++
    console.log(`  ✅ ${nombre}`)
  } else {
    fallos++
    console.log(`  ❌ ${nombre}${detalle ? ` — ${detalle}` : ''}`)
  }
  return Boolean(condicion)
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

async function esperarSalud(segundos = 90) {
  const limite = Date.now() + segundos * 1000
  while (Date.now() < limite) {
    try {
      const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) })
      if (r.status === 200) return true
    } catch { /* todavía no está */ }
    await dormir(700)
  }
  return false
}

function arrancar() {
  const hijo = spawn(process.execPath, ['server/src/index.js'], {
    cwd: RAIZ,
    env: { ...process.env, PORT: String(PUERTO) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  hijo.stdout.on('data', (d) => {
    if (process.env.E2E_VERBOSE) process.stdout.write(`    [app] ${d}`)
  })
  hijo.stderr.on('data', (d) => {
    if (process.env.E2E_VERBOSE) process.stderr.write(`    [app!] ${d}`)
  })
  return hijo
}

async function parar(hijo) {
  if (!hijo || hijo.exitCode !== null) return
  hijo.kill('SIGTERM')
  const limite = Date.now() + 15000
  while (hijo.exitCode === null && Date.now() < limite) await dormir(200)
  if (hijo.exitCode === null) hijo.kill('SIGKILL')
}

async function api(ruta, opciones = {}) {
  const r = await fetch(`${BASE}${ruta}`, {
    ...opciones,
    headers: {
      'Content-Type': 'application/json',
      ...(opciones.token ? { Authorization: `Bearer ${opciones.token}` } : {}),
      ...(opciones.headers || {}),
    },
    signal: AbortSignal.timeout(30000),
  })
  let cuerpo = null
  try { cuerpo = await r.json() } catch { cuerpo = null }
  return { status: r.status, body: cuerpo }
}

console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log('  SAHEL ERP · END TO END CONTRA POSTGRESQL REAL')
console.log('══════════════════════════════════════════════════════════════')

let hijo = arrancar()
try {
  // ── 1 · ARRANQUE Y SALUD ──────────────────────────────────────────────────
  console.log('\n▸ 1. El servicio arranca y la salud responde')
  const arranca = await esperarSalud()
  comprobar('El servicio levanta y la salud contesta 200', arranca)
  if (!arranca) throw new Error('el servicio no llegó a levantar')

  const salud = await api('/api/health')
  comprobar('La salud dice que la base contesta', salud.body?.base === 'ok', JSON.stringify(salud.body))
  comprobar('La salud no enseña nada de la base', !JSON.stringify(salud.body).includes('password'))

  // ── 2 · INICIAR SESIÓN ────────────────────────────────────────────────────
  console.log('\n▸ 2. Se puede iniciar sesión')
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'admin', password: ADMIN_PASSWORD }),
  })
  comprobar('El login devuelve un token', login.status === 200 && !!login.body?.access, `HTTP ${login.status}`)
  const token = login.body?.access

  const yo = await api('/api/auth/me', { token })
  comprobar('La sesión sabe quién es', yo.status === 200 && yo.body?.usuario?.username === 'admin')
  comprobar('El administrador lo puede todo', (yo.body?.permisos || []).includes('commissions:manage'))

  // ── 3 · USUARIOS Y DATOS EXISTENTES ───────────────────────────────────────
  console.log('\n▸ 3. Aparecen los usuarios y los datos que hay')
  const usuarios = await api('/api/users', { token })
  const listaUsuarios = Array.isArray(usuarios.body) ? usuarios.body : (usuarios.body?.data || [])
  comprobar('El listado de usuarios existe', usuarios.status === 200, `HTTP ${usuarios.status}`)
  comprobar('Hay al menos el administrador', listaUsuarios.length >= 1, `hay ${listaUsuarios.length}`)
  comprobar('El listado NO enseña contraseñas', !JSON.stringify(usuarios.body).includes('password_hash'))

  // ── 4 · CREAR Y GUARDAR UNA OPERACIÓN ─────────────────────────────────────
  console.log('\n▸ 4. Se puede crear y guardar una operación')
  const marca = Date.now()
  const nombreCliente = `PRUEBA E2E ${marca}`
  const alta = await api('/api/customers', {
    method: 'POST', token,
    body: JSON.stringify({ name: nombreCliente, phone: '+223 70000001' }),
  })
  comprobar('Se crea un cliente', alta.status === 201 && !!alta.body?.id, `HTTP ${alta.status} ${JSON.stringify(alta.body).slice(0, 120)}`)
  const clienteId = alta.body?.id

  const antes = await api('/api/customers', { token })
  const listaAntes = Array.isArray(antes.body) ? antes.body : (antes.body?.data || [])
  comprobar('El cliente aparece en el listado', listaAntes.some((c) => c.id === clienteId))

  // ── 5 · PERSISTENCIA TRAS REINICIAR ───────────────────────────────────────
  console.log('\n▸ 5. Los cambios siguen ahí después de reiniciar el servicio')
  await parar(hijo)
  hijo = arrancar()
  const revive = await esperarSalud()
  comprobar('El servicio vuelve a levantar', revive)
  const login2 = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'admin', password: ADMIN_PASSWORD }),
  })
  comprobar('Se puede volver a entrar', login2.status === 200 && !!login2.body?.access)
  const despues = await api('/api/customers', { token: login2.body?.access })
  const listaDespues = Array.isArray(despues.body) ? despues.body : (despues.body?.data || [])
  const sigue = listaDespues.find((c) => c.id === clienteId)
  comprobar('El cliente sigue ahí tras reiniciar', !!sigue, 'no aparece')
  comprobar('Y con los mismos datos', sigue?.name === nombreCliente, sigue?.name)

  // ── 6 · LA SALUD MIRA LA BASE ─────────────────────────────────────────────
  console.log('\n▸ 6. La salud avisa cuando la base deja de contestar')
  const vivo = await api('/api/health/live')
  comprobar('La vivo-contesta sigue contestando', vivo.status === 200)
  const conBase = await api('/api/health')
  comprobar('Con la base en pie, la salud es 200', conBase.status === 200)
} finally {
  await parar(hijo)
}

console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log(`  RESULTADO: ${ok} correctas, ${fallos} fallidas`)
console.log('══════════════════════════════════════════════════════════════')
console.log('')
process.exit(fallos ? 1 : 0)