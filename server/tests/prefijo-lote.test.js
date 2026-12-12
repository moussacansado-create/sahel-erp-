/**
 * EL PREFIJO DEL LOTE: LO QUE LA BASE ADMITE
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * EL DEFECTO
 *
 * El prefijo del lote de un producto se deducía del SKU cogiendo el SEGUNDO
 * segmento: «PT-DES-750» → «DES». Lo que no se miraba es que el CHECK de la
 * base, `lots_code_check`, es `^[A-Z][A-Z0-9]{0,3}-...`: el prefijo tiene
 * que EMPEZAR POR LETRA.
 *
 * Y hay SKUs cuyo segundo segmento es un número: «ALM-001», «JAB-1L». Ahí el
 * prefijo deducido era «001» o «1L», y la recepción de mercancía moría con
 * «violates check constraint lots_code_check». Por fuera: «Los datos no
 * cumplen las reglas del sistema», que no dice qué regla ni por qué.
 *
 * Lo que significaba en el almacén: un producto con el SKU mal elegido NO
 * PODÍA RECIBIR MERCANCÍA. Y el SKU lo elige quien da de alta el producto.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * LO QUE ESTA PRUEBA FIXA
 *
 *   · Que el prefijo deducido SIEMPRE vale: letra al principio, de dos a
 *     cuatro caracteres. El segmento que no vale se salta, no se usa.
 *   · Que el comportamiento de siempre se conserva: «PT-DES-750» sigue
 *     dando «DES».
 *   · Que un `lot_prefix` guardado que no vale (por el camino viejo) se
 *     corrige, en vez de dejar el artículo sin poder recibir.
 *   · Que un SKU del que no se puede sacar ningún prefijo da un error CON
 *     CÓDIGO y con lo que hay que hacer, no un 500 mudo.
 *   · Y, sobre todo, que la recepción funciona de verdad y el lote que sale
 *     cumple el CHECK de la base.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 */

process.env.DATABASE_URL = ''
process.env.JWT_SECRET = 'clave-de-pruebas-prefijo-lote-suficientemente-larga-1234567890'
process.env.NODE_ENV = 'test'

const { baseDePrueba, comprobar, seccion, resumen, query, one, crearUsuario, crearItem } =
  await import('./banco.js')
const { createApp } = await import('../src/app.js')
const { request } = await import('./supertest-helper.js')
const { closeDb } = await import('../src/db/client.js')
const { deducirPrefijoDeLote, prefijoDeLoteValido } = await import('../src/core/codigos.js')

console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log('  Sahel ERP · EL PREFIJO DEL LOTE')
console.log('══════════════════════════════════════════════════════════════')

await baseDePrueba()
const app = createApp()

const almacen = await crearUsuario('almacen-prefijo', 'ALMACEN')
const admin = await crearUsuario('jefe-prefijo', 'ADMIN')
const tok = (await request(app).post('/api/auth/login')
  .send({ username: almacen.username, password: 'contrasena-de-prueba-1' })).body?.access
const tokAdmin = (await request(app).post('/api/auth/login')
  .send({ username: admin.username, password: 'contrasena-de-prueba-1' })).body?.access

// ─────────────────────────────────────────────────────────────────────────────
seccion('1 · LA DEDUCCIÓN')

comprobar('«PT-DES-750» sigue dando «DES»: lo de siempre no se toca',
  deducirPrefijoDeLote('PT-DES-750') === 'DES', String(deducirPrefijoDeLote('PT-DES-750')))
comprobar('«ALM-001» da «ALM»: el «001» no puede empezar un código de lote',
  deducirPrefijoDeLote('ALM-001') === 'ALM', String(deducirPrefijoDeLote('ALM-001')))
comprobar('«JAB-1L» da «JAB»',
  deducirPrefijoDeLote('JAB-1L') === 'JAB', String(deducirPrefijoDeLote('JAB-1L')))
comprobar('«DESINFECTANTE750» da «DESI»',
  deducirPrefijoDeLote('DESINFECTANTE750') === 'DESI', String(deducirPrefijoDeLote('DESINFECTANTE750')))
comprobar('Un SKU de un solo carácter no da prefijo, y se dice',
  deducirPrefijoDeLote('X') === null, String(deducirPrefijoDeLote('X')))
comprobar('«PT-9» tampoco: «PT» es el marcador de tipo, no un nombre de producto',
  deducirPrefijoDeLote('PT-9') === null, String(deducirPrefijoDeLote('PT-9')))
comprobar('Ni «MP-1»', deducirPrefijoDeLote('MP-1') === null,
  String(deducirPrefijoDeLote('MP-1')))

comprobar('Un prefijo que empieza por dígito NO vale', prefijoDeLoteValido('001') === null)
comprobar('Uno de una sola letra tampoco', prefijoDeLoteValido('A') === null)
comprobar('Uno de letra y cifras sí', prefijoDeLoteValido('des2') === 'DES2')

// ─────────────────────────────────────────────────────────────────────────────
seccion('2 · RECIBIR MERCANCÍA CON UN SKU MAL ELEGIDO')

const item = await crearItem({
  sku: 'ALM-001', name: 'Detergente líquido 1 L', kind: 'FINISHED_GOOD', unitCode: 'L', cost: 750,
})

const recepcion = await request(app).post('/api/inventory/recepciones')
  .set('Authorization', 'Bearer ' + tok)
  .send({ itemId: item.id, cantidad: 100, caducidad: '2027-06-30', costeUnitario: 750 })

comprobar('La recepción entra (201): el SKU no lo puede parar', recepcion.status === 201,
  recepcion.status + ' ' + JSON.stringify(recepcion.body))

const lote = await one('SELECT id, code FROM lots WHERE item_id = $1 LIMIT 1', [item.id])
comprobar('El lote existe', Boolean(lote), String(lote?.id))
comprobar('Y su código cumple el CHECK de la base (letra al principio)',
  Boolean(lote) && /^[A-Z][A-Z0-9]{0,3}-[A-Z0-9][A-Z0-9-]{0,29}$/.test(String(lote.code)),
  lote?.code)

const guardado = await one('SELECT lot_prefix FROM items WHERE id = $1', [item.id])
comprobar('Y el prefijo queda guardado, y vale',
  prefijoDeLoteValido(guardado?.lot_prefix) !== null, String(guardado?.lot_prefix))

// ─────────────────────────────────────────────────────────────────────────────
seccion('3 · UN PREFIJO GUARDADO QUE NO VALE SE CORRIGE')

// Así quedó un artículo con el camino viejo: el prefijo guardado empezaba
// por un dígito, y la recepción moría en el CHECK.
const item2 = await crearItem({
  sku: 'ALM-002', name: 'Jabón de manos 500 ml', kind: 'FINISHED_GOOD', unitCode: 'L', cost: 400,
})
await query('UPDATE items SET lot_prefix = $1 WHERE id = $2', ['002', item2.id])

const recepcion2 = await request(app).post('/api/inventory/recepciones')
  .set('Authorization', 'Bearer ' + tok)
  .send({ itemId: item2.id, cantidad: 60, caducidad: '2027-08-31', costeUnitario: 400 })

comprobar('La recepción entra igualmente (201)', recepcion2.status === 201,
  recepcion2.status + ' ' + JSON.stringify(recepcion2.body))

const guardado2 = await one('SELECT lot_prefix FROM items WHERE id = $1', [item2.id])
comprobar('Y el prefijo guardado se ha corregido solo',
  prefijoDeLoteValido(guardado2?.lot_prefix) !== null, String(guardado2?.lot_prefix))

// ─────────────────────────────────────────────────────────────────────────────
seccion('4 · UN SKU DEL QUE NO SE PUEDE SACAR NADA DICE QUÉ HACER')

// «A-1» es un SKU válido (el CHECK del SKU pide tres caracteres como mínimo)
// del que no sale ningún prefijo: «A» es de una letra y «1» empieza por
// un dígito.
const item3 = await crearItem({
  sku: 'A-1', name: 'Producto sin nombre de serie', kind: 'FINISHED_GOOD', unitCode: 'L', cost: 100,
})
const recepcion3 = await request(app).post('/api/inventory/recepciones')
  .set('Authorization', 'Bearer ' + tok)
  .send({ itemId: item3.id, cantidad: 10, caducidad: '2027-06-30', costeUnitario: 100 })

comprobar('No es un 500 mudo: es un 409 con código',
  recepcion3.status === 409 && recepcion3.body?.codigo === 'PREFIJO_LOTE_INVALIDO',
  recepcion3.status + ' ' + JSON.stringify(recepcion3.body))
comprobar('Y el mensaje dice qué hacer',
  /prefijo/i.test(String(recepcion3.body?.error || '')), String(recepcion3.body?.error))

// ─────────────────────────────────────────────────────────────────────────────
seccion('5 · EL ALTA DEL PRODUCTO AVISA, PARA QUE NO FALLE TRES PANTALLAS DESPUÉS')

const unidad = (await one('SELECT id FROM units WHERE code = $1', ['L'])).id
const alta = await request(app).post('/api/items')
  .set('Authorization', 'Bearer ' + tokAdmin)
  .send({
    sku: 'PT-9', name: 'Producto sin serie propia', category_kind: 'FINISHED_GOOD',
    unit_id: unidad, sale_price: 100,
  })

comprobar('El alta del producto sale (201)', alta.status === 201,
  alta.status + ' ' + JSON.stringify(alta.body))
comprobar('Y avisa de que ese SKU no da prefijo utilizable',
  typeof alta.body?.aviso_prefijo === 'string' && /prefijo/i.test(alta.body.aviso_prefijo),
  String(alta.body?.aviso_prefijo))
comprobar('Y el aviso dice qué hacer',
  /PT-JAB-1L/.test(String(alta.body?.aviso_prefijo || '')),
  String(alta.body?.aviso_prefijo))

const altaBuena = await request(app).post('/api/items')
  .set('Authorization', 'Bearer ' + tokAdmin)
  .send({
    sku: 'PT-JAB-1L', name: 'Jabón de manos 500 ml', category_kind: 'FINISHED_GOOD',
    unit_id: unidad, sale_price: 100,
  })
comprobar('Con un SKU bueno, el alta sale y crea la serie',
  altaBuena.status === 201 && altaBuena.body?.serie_creada === 'JAB',
  altaBuena.status + ' ' + String(altaBuena.body?.serie_creada))
comprobar('Y no avisa de nada', !altaBuena.body?.aviso_prefijo,
  String(altaBuena.body?.aviso_prefijo))

// ─────────────────────────────────────────────────────────────────────────────
seccion('6 · NO QUEDAN SERIES BASURA')

const series = await query("SELECT codigo, prefijo FROM config_series WHERE prefijo ~ '^[0-9]'")
comprobar('Ninguna serie empieza por un dígito', series.length === 0,
  series.map((s) => s.codigo).join(' '))

// ─────────────────────────────────────────────────────────────────────────────
const r = resumen()
console.log(r.mensajes.join('\n'))
console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log('  RESULTADO: ' + r.ok + ' correctas, ' + r.fallos + ' fallidas')
console.log('══════════════════════════════════════════════════════════════')
console.log('')

await closeDb()
process.exit(r.fallos ? 1 : 0)
