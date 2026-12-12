/**
 * CONCURRENCIA DEL FEFO: DOS SALIDAS A LA VEZ.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * EL DEFECTO
 *
 * El reparto por FEFO se leía de la vista, se repartía la cantidad entre los
 * lotes leídos y DESPUÉS se bloqueaban los lotes. En ese orden, la cantidad que
 * se repartía era la de ANTES del bloqueo: la de un momento en que todavía no
 * lo sabía nadie.
 *
 * Con dos salidas simultáneas, las dos leían la misma lista, las dos cogían el
 * primer lote y las dos repartían sobre él. La primera se lo llevaba. La
 * segunda, al bloquearlo, se encontraba con que ya no había, y fallaba con
 * «el lote está agotado» — EN VEZ DE PASAR AL SIGUIENTE, que sí tenía
 * existencias.
 *
 * Contra PostgreSQL de verdad pasaban DOS salidas de diez. Contra PGlite
 * pasaban seis, porque PGlite serializa por su cuenta y nunca se cruzaban.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * LA PRUEBA
 *
 * Tres lotes de 100 unidades cada uno, y diez salidas de 25 a la vez. Hay
 * existencias de sobra (300 para 250), así que TODAS tienen que salir bien.
 * Y el consumo tiene que respetar el FEFO: primero el lote que caduca antes,
 * luego el siguiente.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTA PRUEBA SOLO TIENE SENTIDO EN POSTGRESQL REAL
 *
 * PGlite se serializa solo: no hay dos transacciones a la vez, y por eso el
 * defecto NO se reproduce. Una prueba que pasara en PGlite no valdría como
 * prueba de nada. Con `DATABASE_URL_PRUEBAS` apuntando a un PostgreSQL de
 * verdad, esto es una prueba de verdad.
 *
 */

process.env.DATABASE_URL = ''
process.env.JWT_SECRET = 'clave-de-pruebas-fefo-suficientemente-larga-1234567890'
process.env.NODE_ENV = 'test'
// Diez salidas a la vez necesitan diez conexiones. Se suben el tope para que
// ninguna espere por un hueco y el reparto se parezca al de producción.
process.env.DATABASE_POOL_MAX = process.env.DATABASE_POOL_MAX || '20'

const { baseDePrueba, comprobar, seccion, resumen, query, one, crearUsuario, crearItem } =
  await import('./banco.js')
const { createApp } = await import('../src/app.js')
const { request } = await import('./supertest-helper.js')
const { closeDb } = await import('../src/db/client.js')

console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log('  Sahel ERP · CONCURRENCIA DEL FEFO')
console.log('══════════════════════════════════════════════════════════════')

await baseDePrueba()
const app = createApp()

const admin = await crearUsuario('admin-fefo', 'ADMIN')
const TOK = (await request(app).post('/api/auth/login')
  .send({ username: admin.username, password: 'contrasena-de-prueba-1' })).body.access

const post = (ruta, cuerpo) =>
  request(app).post(ruta).set('Authorization', `Bearer ${TOK}`).send(cuerpo)

const UNIDAD_L = (await one('SELECT id FROM units WHERE code=$1', ['L'])).id

/** Fecha a días vista: los lotes se caducan por orden, y el FEFO los gasta en ese orden. */
function enDias(dias) {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/**
 * Crea un artículo con sus lotes, por la API, y devuelve sus códigos.
 * Los lotes se meten con la caducidad en orden: el primero caduca antes.
 */
async function articuloConLotes(sku, lotesDefs) {
  const item = await crearItem({
    sku, name: `Articulo ${sku}`, kind: 'RAW_MATERIAL',
    unitId: UNIDAD_L, unitCode: 'L', minStock: 0, cost: 1,
  })
  for (const l of lotesDefs) {
    const r = await post('/api/inventory/recepciones', {
      itemId: item.id, cantidad: l.qty, caducidad: enDias(l.dias),
    })
    if (r.status !== 201) throw new Error('No se pudo crear el lote: ' + JSON.stringify(r.body))
  }
  const lotes = await query(
    `SELECT l.code, l.qty_available, l.expiry_date
       FROM lots l WHERE l.item_id = $1 ORDER BY l.expiry_date, l.id`, [item.id])
  return { itemId: item.id, lotes: lotes.map(l => ({
    code: l.code, disponible: Number(l.qty_available), caducidad: l.expiry_date,
  })) }
}

/** Estado de los lotes de un artículo, por código. */
async function estadoDe(itemId) {
  const filas = await query(
    `SELECT code, qty_available FROM lots WHERE item_id = $1 ORDER BY id`, [itemId])
  return filas.map(f => ({ code: f.code, disponible: Number(f.qty_available) }))
}

/**
 * Lanza N salidas A LA VEZ y devuelve las respuestas.
 *
 * `Promise.all` de verdad: las N peticiones salen en el mismo tick y el
 * servidor las atiende en paralelo, cada una en su propia conexión y su
 * propia transacción. Es la situación que rompía el FEFO.
 */
function salidasEnParalelo(n, cuerpo) {
  return Promise.all(Array.from({ length: n }, () => post('/api/inventory/ajustes', cuerpo)))
}

// ─────────────────────────────────────────────────────────────────────────────
seccion('1. Diez salidas a la vez sobre tres lotes: todas tienen que salir bien')

{
  const { itemId, lotes } = await articuloConLotes('FEFO-A', [
    { qty: 100, dias: 10 },
    { qty: 100, dias: 20 },
    { qty: 100, dias: 30 },
  ])
  comprobar('Se crean tres lotes de 100 unidades', lotes.length === 3, `${lotes.length}`)

  const respuestas = await salidasEnParalelo(10, {
    itemId, cantidad: -25, motivo: 'Salida simultanea de prueba FEFO',
  })
  const buenas = respuestas.filter(r => r.status === 200)
  const malas = respuestas.filter(r => r.status !== 200)

  comprobar('Las diez salidas a la vez se sirven',
    malas.length === 0,
    malas.length ? `${malas.length} fallaron: ${malas[0].body?.error}` : '')
  comprobar('Ninguna falla con «lote agotado»',
    !malas.some(r => /agotado/i.test(String(r.body?.error || ''))),
    malas.map(r => r.body?.error).join(' | '))

  const estado = await estadoDe(itemId)
  const total = estado.reduce((t, l) => t + l.disponible, 0)
  comprobar('Quedan 50 unidades (300 − 250 salidas)', total === 50, `${total}`)

  // El FEFO: el lote que caduca antes se gasta primero.
  comprobar('El primer lote se agotó antes de tocar el tercero',
    estado[0].disponible === 0 && estado[1].disponible === 0 && estado[2].disponible === 50,
    estado.map(l => `${l.code}:${l.disponible}`).join(' '))

  // Y el libro mayor tiene que explicar toda la salida.
  const movs = await query(
    `SELECT COALESCE(SUM(ABS(qty)),0) AS total, COUNT(*) AS n
       FROM stock_movements
      WHERE item_id = $1 AND qty < 0`, [itemId])
  comprobar('El libro mayor suma las 250 unidades salidas',
    Number(movs[0].total) === 250, `${movs[0].total}`)
  const negativos = await query(`SELECT count(*) c FROM lots WHERE qty_available < 0`)
  comprobar('Y no hay ningún lote en negativo', Number(negativos[0].c) === 0, `${negativos[0].c}`)
}

// ─────────────────────────────────────────────────────────────────────────────
seccion('2. Dos salidas de 100 a la vez sobre dos lotes de 100: la segunda pasa al siguiente')

{
  // Este es el caso exacto del defecto: las dos salidas caben JUSTAS en los
  // dos lotes. Antes, la segunda fallaba con «el lote está agotado».
  const { itemId } = await articuloConLotes('FEFO-B', [
    { qty: 100, dias: 5 },
    { qty: 100, dias: 15 },
  ])

  const [a, b] = await salidasEnParalelo(2, {
    itemId, cantidad: -100, motivo: 'Dos salidas justas a la vez',
  })

  comprobar('La primera salida se sirve', a.status === 200, `${a.status} ${a.body?.error}`)
  comprobar('La segunda tambien se sirve, con el siguiente lote',
    b.status === 200, `${b.status} ${b.body?.error}`)

  const estado = await estadoDe(itemId)
  comprobar('Los dos lotes quedan a cero',
    estado.every(l => l.disponible === 0), estado.map(l => `${l.code}:${l.disponible}`).join(' '))

  // Cada salida cogió UN lote: ninguna partió su salida en dos, porque cada
  // lote daba exactamente para una.
  const repartos = [a, b].map(r => (r.body?.movimientos || []).length)
  comprobar('Cada salida cogió un lote entero', repartos.every(n => n === 1), repartos.join(' '))
}

// ─────────────────────────────────────────────────────────────────────────────
seccion('3. Una salida mayor que un lote: se reparte entre los lotes, en orden FEFO')

{
  const { itemId, lotes } = await articuloConLotes('FEFO-C', [
    { qty: 100, dias: 8 },
    { qty: 100, dias: 18 },
  ])

  const r = await post('/api/inventory/ajustes', {
    itemId, cantidad: -150, motivo: 'Salida que no cabe en un lote',
  })

  comprobar('La salida de 150 se sirve', r.status === 200, `${r.status} ${r.body?.error}`)
  const movs = r.body?.movimientos || []
  comprobar('Se reparte entre los DOS lotes', movs.length === 2, `${movs.length} lotes`)

  const orden = movs.map(m => m.lote)
  comprobar('Primero el lote que caduca antes',
    orden[0] === lotes[0].code && orden[1] === lotes[1].code, orden.join(' → '))
  comprobar('Cien del primero y cincuenta del segundo',
    Math.abs(movs[0].qty - 100) < 0.001 && Math.abs(movs[1].qty - 50) < 0.001,
    movs.map(m => `${m.lote}:${m.qty}`).join(' '))

  const estado = await estadoDe(itemId)
  comprobar('Quedan 50 unidades en el segundo lote',
    estado[0].disponible === 0 && estado[1].disponible === 50,
    estado.map(l => `${l.code}:${l.disponible}`).join(' '))
}

// ─────────────────────────────────────────────────────────────────────────────
seccion('4. Dos salidas que NO caben: la segunda lo dice, sin mentir')

{
  const { itemId } = await articuloConLotes('FEFO-D', [
    { qty: 50, dias: 6 },
    { qty: 50, dias: 16 },
  ])

  const respuestas = await salidasEnParalelo(3, {
    itemId, cantidad: -50, motivo: 'Tres salidas para dos lotes',
  })
  const buenas = respuestas.filter(r => r.status === 200).length
  comprobar('Solo se sirven dos de las tres salidas', buenas === 2, `${buenas}`)
  comprobar('La que no cabe lo dice con claridad',
    respuestas.some(r => r.status === 409 && /falta/i.test(String(r.body?.error || ''))),
    respuestas.filter(r => r.status !== 200).map(r => r.body?.error).join(' | '))

  const total = (await estadoDe(itemId)).reduce((t, l) => t + l.disponible, 0)
  comprobar('No se ha creado stock de la nada', total === 0, `${total}`)
}

// ─────────────────────────────────────────────────────────────────────────────
const r = resumen()
console.log(r.mensajes.join('\n'))
console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log(`  RESULTADO: ${r.ok} correctas, ${r.fallos} fallidas`)
console.log('══════════════════════════════════════════════════════════════')
console.log('')

await closeDb()
process.exit(r.fallos ? 1 : 0)
