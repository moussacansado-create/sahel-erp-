/**
 * EL ROL DE ALMACÉN: QUIÉN RECIBE Y QUIÉN AJUSTA
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * LA DECISIÓN
 *
 * Del responsable del ERP, 12 de diciembre de 2026:
 *
 *   «Recepción de mercancía y ajustes de stock: ADMIN y responsables de
 *    almacén expresamente autorizados, con registro de cada movimiento.»
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * EL AGUJERO QUE ESTA PRUEBA TAPA
 *
 * `inventory:create` (registrar una recepción) e `inventory:edit` (hacer un
 * ajuste) los tenía SOLO ADMIN. Eso convertía el almacén en cosa del
 * administrador: o entraba el administrador a registrar la mercancía, o el
 * almacén apuntaba las entradas en un papel y las metía alguien después. Y
 * en ese segundo caso el movimiento entra días después y con la fecha en que
 * se metió, no con la fecha en que llegó el camión. Sin trazabilidad.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * LO QUE ESTA PRUEBA FIXA
 *
 *   1 · La matriz del rol es EXACTA: diez permisos, ni uno más ni uno menos.
 *       Que el almacén no se convierta en un segundo administrador «por
 *       comodidad» y que no se quede sin poder trabajar.
 *   2 · El almacén PUEDE recibir y ajustar, y CADA movimiento queda
 *       registrado: en `stock_movements` (el libro de existencias) y en
 *       `audit_log` (quién lo hizo). Sin registro, no hay trazabilidad.
 *   3 · El almacén NO PUEDE tocar nada más: ni compras, ni ventas, ni caja,
 *       ni clientes, ni usuarios, ni producción, ni el estado de los lotes.
 *       Que el 403 del servidor sea un 403 de verdad.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTA PRUEBA SE QUEDA EN EL REPOSITORIO
 *
 * Porque un permiso se puede cambiar sin que se note. Si mañana alguien le
 * añade `sales:create` al rol de almacén «porque el almacén también
 * necesita ver las ventas», esta prueba se pone roja y dice por qué.
 */

process.env.DATABASE_URL = ''
process.env.JWT_SECRET = 'clave-de-pruebas-almacen-suficientemente-larga-1234567890'
process.env.NODE_ENV = 'test'

const { baseDePrueba, comprobar, seccion, resumen, query, one, crearUsuario, crearItem } =
  await import('./banco.js')
const { createApp } = await import('../src/app.js')
const { request } = await import('./supertest-helper.js')
const { closeDb } = await import('../src/db/client.js')

console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log('  Sahel ERP · EL ROL DE ALMACÉN')
console.log('══════════════════════════════════════════════════════════════')

await baseDePrueba()
const app = createApp()

const almacen = await crearUsuario('almacen-1', 'ALMACEN')
const admin = await crearUsuario('jefe-almacen', 'ADMIN')

/** Entra con su usuario y devuelve el token. */
async function entrar(usuario) {
  const r = await request(app).post('/api/auth/login')
    .send({ username: usuario.username, password: 'contrasena-de-prueba-1' })
  return r.body?.access
}

const tokAlmacen = await entrar(almacen)
const tokAdmin = await entrar(admin)
comprobar('El usuario de almacén puede entrar', Boolean(tokAlmacen))
comprobar('Y el administrador también', Boolean(tokAdmin))

// ─────────────────────────────────────────────────────────────────────────────
seccion('1 · LA MATRIZ DEL ROL: EXACTAMENTE ESOS')

const ESPERADOS = [
  'alerts:view',
  'dashboard:view',
  'history:view',
  'inventory:create',
  'inventory:edit',
  'inventory:view',
  'lots:view',
  'packaging:view',
  'products:view',
  'raw_materials:view',
]

const delRol = await query(
  `SELECT p.module || ':' || p.action AS permiso
     FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id
     JOIN permissions p ON p.id = rp.permission_id
    WHERE r.code = 'ALMACEN'
    ORDER BY 1`)
const tiene = delRol.map((x) => x.permiso)

comprobar('El rol ALMACEN existe', tiene.length > 0, tiene.join(' '))
comprobar('Tiene exactamente los ' + ESPERADOS.length + ' permisos de almacén',
  tiene.length === ESPERADOS.length && tiene.every((p) => ESPERADOS.includes(p)),
  tiene.join(' '))
comprobar('Y ni uno de más', tiene.filter((p) => !ESPERADOS.includes(p)).length === 0,
  tiene.filter((p) => !ESPERADOS.includes(p)).join(' '))
comprobar('Ni uno de menos', ESPERADOS.filter((p) => !tiene.includes(p)).length === 0,
  ESPERADOS.filter((p) => !tiene.includes(p)).join(' '))

// Los módulos que el almacén puede tocar. Todo lo demás, ni lo roza.
const MODULOS_DE_ALMACEN = ['inventory', 'lots', 'raw_materials', 'packaging',
  'products', 'dashboard', 'alerts', 'history']
const fuera = tiene.filter((p) => !MODULOS_DE_ALMACEN.includes(p.split(':')[0]))
comprobar('Ningún permiso fuera de los módulos de almacén', fuera.length === 0, fuera.join(' '))

// ─────────────────────────────────────────────────────────────────────────────
seccion('2 · EL ALMACÉN RECIBE MERCANCÍA, Y QUEDA REGISTRADO')

const item = await crearItem({
  sku: 'ALM-001', name: 'Detergente líquido 1 L', kind: 'FINISHED_GOOD', unitCode: 'L', cost: 750,
})

const recepcion = await request(app).post('/api/inventory/recepciones')
  .set('Authorization', 'Bearer ' + tokAlmacen)
  .send({ itemId: item.id, cantidad: 120, caducidad: '2027-06-30', costeUnitario: 750 })

comprobar('El almacén registra la recepción (201)', recepcion.status === 201,
  recepcion.status + ' ' + JSON.stringify(recepcion.body))

const movs = await query(
  `SELECT movement_type, qty, balance_after, created_by, lot_id
     FROM stock_movements WHERE item_id = $1 ORDER BY id`, [item.id])
comprobar('Queda el movimiento en el libro de existencias', movs.length === 1, String(movs.length))
comprobar('Es una RECEPTION de 120 unidades',
  Boolean(movs[0]) && movs[0].movement_type === 'RECEPTION'
    && Math.abs(Number(movs[0].qty) - 120) < 0.001,
  movs[0] ? movs[0].movement_type + ' ' + movs[0].qty : '')
comprobar('Y el stock del artículo queda en 120',
  Boolean(movs[0]) && Math.abs(Number(movs[0].balance_after) - 120) < 0.001,
  movs[0] ? String(movs[0].balance_after) : '')
comprobar('Y lo ha hecho el usuario de almacén, no otro',
  Boolean(movs[0]) && Number(movs[0].created_by) === Number(almacen.id),
  movs[0] ? String(movs[0].created_by) + ' vs ' + almacen.id : '')

const aud = await one('SELECT count(*)::int AS n FROM audit_log WHERE user_id = $1', [almacen.id])
comprobar('Y queda en el registro de auditoría', Number(aud?.n ?? 0) > 0, String(aud?.n))

// ─────────────────────────────────────────────────────────────────────────────
seccion('3 · EL ALMACÉN AJUSTA EXISTENCIAS, Y QUEDA REGISTRADO')

const ajuste = await request(app).post('/api/inventory/ajustes')
  .set('Authorization', 'Bearer ' + tokAlmacen)
  .send({ itemId: item.id, cantidad: -20, motivo: 'Cajas rotas en el almacén' })

comprobar('El almacén ajusta existencias (200)', ajuste.status === 200,
  ajuste.status + ' ' + JSON.stringify(ajuste.body))

const ajustes = await query(
  `SELECT movement_type, qty, balance_after, created_by, reason
     FROM stock_movements
    WHERE item_id = $1 AND movement_type LIKE 'ADJUSTMENT%' ORDER BY id`,
  [item.id])
comprobar('Queda el ajuste en el libro de existencias', ajustes.length === 1, String(ajustes.length))
comprobar('Es una salida de 20 unidades, y con motivo (la base lo exige)',
  Boolean(ajustes[0]) && ajustes[0].movement_type === 'ADJUSTMENT_OUT'
    && Math.abs(Number(ajustes[0].qty) + 20) < 0.001 && Boolean(ajustes[0].reason),
  ajustes[0] ? ajustes[0].movement_type + ' ' + ajustes[0].qty : '')
comprobar('Y lo ha hecho el usuario de almacén',
  Boolean(ajustes[0]) && Number(ajustes[0].created_by) === Number(almacen.id))
comprobar('Y el stock queda en 100',
  Boolean(ajustes[0]) && Math.abs(Number(ajustes[0].balance_after) - 100) < 0.001,
  ajustes[0] ? String(ajustes[0].balance_after) : '')

// ─────────────────────────────────────────────────────────────────────────────
seccion('4 · LO QUE EL ALMACÉN NO PUEDE HACER')

const CERRADAS = [
  ['comprar', '/api/purchases', 'post'],
  ['vender', '/api/orders', 'post'],
  ['mover la caja', '/api/caja/traspasos', 'post'],
  ['dar de alta clientes', '/api/customers', 'post'],
  ['crear usuarios', '/api/users', 'post'],
  ['lanzar producción', '/api/productions', 'post'],
  ['editar recetas', '/api/recipes', 'post'],
]

for (const [nombre, ruta, metodo] of CERRADAS) {
  const res = await request(app)[metodo](ruta).set('Authorization', 'Bearer ' + tokAlmacen).send({})
  comprobar('El almacén NO puede ' + nombre + ' (403)', res.status === 403,
    ruta + ' → ' + res.status + ' ' + res.error)
}

const lote = await one('SELECT id FROM lots WHERE item_id = $1 LIMIT 1', [item.id])
const cambio = await request(app).put('/api/lots/' + lote.id + '/estado')
  .set('Authorization', 'Bearer ' + tokAlmacen).send({ status: 'QUARANTINE' })
comprobar('El almacén NO puede cambiar el estado de un lote (403)', cambio.status === 403,
  String(cambio.status))

// El 403 no es solo un número: queda anotado como denegado.
const denegados = await one(
  `SELECT count(*)::int AS n FROM audit_log
    WHERE user_id = $1 AND outcome = 'DENIED'`, [almacen.id])
comprobar('Y el intento queda anotado como denegado', Number(denegados?.n ?? 0) > 0,
  String(denegados?.n))

// ─────────────────────────────────────────────────────────────────────────────
seccion('5 · ADMIN PUEDE TAMBIÉN: LA DECISIÓN ES «ADMIN Y ALMACÉN»')

const recepcionAdmin = await request(app).post('/api/inventory/recepciones')
  .set('Authorization', 'Bearer ' + tokAdmin)
  .send({ itemId: item.id, cantidad: 30, caducidad: '2027-09-30', costeUnitario: 750 })
comprobar('ADMIN también registra recepciones (201)', recepcionAdmin.status === 201,
  recepcionAdmin.status + ' ' + JSON.stringify(recepcionAdmin.body))

const ultimos = await query(
  `SELECT created_by FROM stock_movements WHERE item_id = $1 ORDER BY id DESC LIMIT 1`,
  [item.id])
comprobar('Y el movimiento es suyo',
  Boolean(ultimos[0]) && Number(ultimos[0].created_by) === Number(admin.id))

// ─────────────────────────────────────────────────────────────────────────────
seccion('6 · LA PANTALLA DE PERMISOS LO VE')

const matriz = await request(app).get('/api/permissions').set('Authorization', 'Bearer ' + tokAdmin)
const roles = (matriz.body && matriz.body.roles) || []
const fila = roles.find((r) => r.code === 'ALMACEN')
const cuenta = fila
  ? (Array.isArray(fila.permisos) ? fila.permisos.length : Object.keys(fila.permisos || {}).length)
  : 0
comprobar('La matriz que ve la pantalla incluye el rol ALMACEN', Boolean(fila),
  roles.map((r) => r.code).join(' '))
comprobar('Y con sus diez permisos', cuenta === 10, String(cuenta))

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
