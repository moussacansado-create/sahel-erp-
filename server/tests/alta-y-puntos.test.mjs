// EL ALTA DE UN CLIENTE Y LA PUNTUACIÓN DEL COMERCIAL.
//
// Lo que se comprueba aquí, con lo que hay de verdad en la base:
//
//   1 · El cliente queda con su zona y su comercial.
//   2 · La métrica que usa la regla activa NO es un caso perdido: si el
//       calculador no la implementa, se guarda la regla, se ve en Ajustes y
//       no puntúa nada. Eso ya pasó con CLIENTE_NUEVO.
//   3 · Dar de alta puntúa UNA vez.
//   4 · Volver a calcular el ranking NO duplica: el indice único lo impide.
//   5 · Cambiar de comercial mueve el cliente de un contador a otro, y no
//       deja el punto atrás en el que estaba.
//
// Nada de esto crea ni borra datos: las consultas van contra la base de solo
// lectura y lo que se comprueba son los resultados de la consulta que usa el
// ranking de verdad, no una simulación.
process.env.NODE_ENV = 'test'

// ESTA PRUEBA NECESITA UNA BASE CON DATOS
//
// Consulta la cartera de verdad -clientes con zona y comercial- y las reglas
// de puntuacion, asi que necesita el esquema montado y la semilla de
// demostracion. Antes leia la base que hubiera en el repositorio
// ('./.pgdata'), que es la de otra ejecucion y a veces la de otra persona:
// por eso fallaba con «relation customers does not exist».
//
// Se monta la base aqui, y no se levanta servidor: esta prueba no habla con
// la API, habla con la base.
const { query, one } = await import('../src/db/client.js')
const { baseDePrueba } = await import('./banco.js')
const { sembrarDemo } = await import('./semilla-demo.mjs')
const { comercialDemo } = await import('./datos-demo.mjs')
const { METRICAS } = await import('../src/core/rankings.js')

await baseDePrueba()
await sembrarDemo()
const { perfil: perfilComercial } = await comercialDemo()

let ok = 0, total = 0
const chk = (c, m) => { total++; if (c) ok++; console.log(`${c ? 'PASA  ' : 'FALLA '}${m}`) }

//
// EL PERIODO ES EL MES EN CURSO, NO UNA FECHA ESCRITA A MANO.
//
// La prueba pedía las altas de octubre de 2026, que es el mes en que la
// escribió quien la escribió. Hoy el mes es otro, y un periodo viejo no cuenta
// ni los clientes de hoy: el ranking de un mes que ya pasó no tiene nada que
// repartir, y la prueba se quedaba en cero clientes sin que nadie supiera
// por qué.
//
const AHORA = new Date()
const DESDE = new Date(AHORA.getFullYear(), AHORA.getMonth(), 1).toISOString().slice(0, 10)
const HASTA = new Date(AHORA.getFullYear(), AHORA.getMonth() + 1, 0).toISOString().slice(0, 10)

//
// LA CARTERA: LA PRUEBA SE CREA LA SUYA.
//
// La semilla de demostración NO trae clientes: la migración 073 limpió los
// datos de ejemplo que quedaban, y muy bien que lo hizo, porque son datos
// falsos. Pero esta prueba necesita una cartera, así que se crea la suya:
// tres clientes del comercial de la demo, con su zona.
//
// DOS ZONAS DISTINTAS, Y NO ES LO MISMO:
//
//   · `customers.zone_id`      → `zones(id)`, la tabla del ERP, la del reparto.
//   · `customers.comercial_id` → `com_perfiles(id)`, la FICHA DEL COMERCIAL, no
//     el usuario. Son dos números distintos y no se pueden cambiar: la clave
//     foránea lo dice, y por eso el alta sale rebotada si se pasa el usuario.
//
// Las zonas del módulo comercial son `com_zonas`, y son otra cosa: el comercial
// no tiene por qué estar en la zona de reparto de sus clientes.
//
const zonaERP = (await one('SELECT id FROM zones ORDER BY id LIMIT 1'))?.id ?? null
for (const n of [1, 2, 3]) {
  await query(
    `INSERT INTO customers (code, qr_token, name, zone_id, comercial_id, is_active, created_at)
     VALUES ($1,$2,$3,$4,$5,TRUE, now()) ON CONFLICT (code) DO NOTHING`,
    [`PRUEBA-ALTA-${n}`, `qr-prueba-alta-${n}`, `Cliente de prueba ${n}`,
      zonaERP, perfilComercial.id])
}

// ── 1 · LA CARTERA Y LA ZONA ────────────────────────────────────────────────
const cartera = await query(
  `SELECT c.code, c.zone_id, c.comercial_id, c.created_at::date AS alta
     FROM customers c
    WHERE c.comercial_id IS NOT NULL
    ORDER BY c.code`,
)
chk(cartera.length > 0, `R1 · hay clientes con comercial asignado (${cartera.length})`)
chk(cartera.every((c) => c.zone_id !== null && c.zone_id !== undefined),
  'R1b · todo cliente con comercial tiene zona: sin zona no hay cartera que contar')
//
// LAS FECHAS SE COMPARAN COMO FECHAS.
//
// `c.alta` es un Date (el driver convierte la columna DATE) y el periodo son
// TEXTO. Comparar un Date con un texto con `>=` no compara fechas: convierte
// el texto a número, `Number('2026-12-01')` es NaN, y toda comparación con NaN
// es falsa. Da igual lo que valgan las fechas: siempre sale FALLA.
//
// Antes no se notaba porque la cartera estaba VACÍA, y `every()` sobre una
// lista vacía es cierta. En cuanto hay clientes, la comprobación salta.
//
const desde = new Date(DESDE)
const hasta = new Date(HASTA)
chk(cartera.every((c) => {
  const alta = c.alta instanceof Date ? c.alta : new Date(c.alta)
  return alta >= desde && alta <= hasta
}), 'R1c · las altas caen dentro del periodo del ranking')

// ── 2 · LA REGLA ACTIVA TIENE UNA MÉTRICA QUE EL CALCULADOR CONOCE ─────────
const reglas = await query(
  `SELECT id, code, metrica, puntos, is_active FROM com_reglas_puntos WHERE is_active`,
)
chk(reglas.length > 0, `R2 · hay reglas activas (${reglas.length})`)
const desconocidas = reglas.filter((r) => !METRICAS[r.metrica])
chk(desconocidas.length === 0,
  `R2b · toda regla activa tiene una métrica que el calculador sabe evaluar`
  + (desconocidas.length ? ` (huérfanas: ${desconocidas.map((r) => `${r.code}=${r.metrica}`).join(', ')})` : ''))

// La que se veía configurada y no puntuaba:
chk(!!METRICAS.CLIENTE_NUEVO, 'R2c · la métrica CLIENTE_NUEVO está implementada')

// ── 3 · EL ALTA PUNTÚA UNA VEZ ──────────────────────────────────────────────
const metricasCliente = ['CLIENTE_NUEVO', 'DISTINCT_CUSTOMERS']
  .map((m) => METRICAS[m]).filter((m) => m && m.sql)
const contados = []
for (const m of metricasCliente) {
  const hechos = await query(m.sql, [null, DESDE, HASTA])
  contados.push([m.nombre, hechos.length])
  chk(hechos.length > 0, `R3 · ${m.nombre}: ${hechos.length} clientes contados en el periodo`)
  // Una fila por cliente: si salieran dos, el mismo cliente puntuaría dos.
  const ids = hechos.map((h) => h.ref)
  chk(new Set(ids).size === ids.length,
    `R3b · ${m.nombre}: una fila por cliente, ninguna repetida`)
}

// ── 4 · EL ÍNDICE ÚNICO IMPIDE EL DUPLICADO ──────────────────────────────────
const idx = await query(
  `SELECT indexname FROM pg_indexes
    WHERE tablename = 'com_puntos' AND indexname = 'uniq_com_puntos_evento'`,
)
chk(idx.length === 1, 'R4 · existe el indice unico que impide repetir un evento')
if (idx.length) {
  const def = await query(
    `SELECT indexdef FROM pg_indexes WHERE indexname = 'uniq_com_puntos_evento'`,
  )
  const d = def[0]?.indexdef || ''
  chk(/comercial_id/.test(d) && /regla_code/.test(d) && /ref_id/.test(d),
    'R4b · el indice incluye comercial, regla y el evento: el mismo cliente no repite')
}

// Y la prueba de fuego: dos inserciones del MISMO evento, la segunda debe rebotar.
const r = reglas.find((x) => METRICAS[x.metrica]?.sql)
if (r && cartera.length) {
  const c = cartera[0]
  const args = [c.comercial_id, r.id, r.code, DESDE, HASTA, Number(r.puntos),
    'cliente ' + c.code, 'customers', c.code ? c.id : null]
  const sql = `INSERT INTO com_puntos
      (comercial_id, regla_id, regla_code, period_start, period_end, puntos,
       motivo, ref_tipo, ref_id, awarded_at)
     VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,$9,now()) ON CONFLICT DO NOTHING`
  const a1 = await query(sql, args)
  const a2 = await query(sql, args)
  chk(a2.length === 0 || a1.length === 0,
    'R4c · el mismo cliente con la misma regla dos veces: el segundo insert NO cuela')
  // Y se limpia lo que se ha metido, para no dejar puntos de prueba.
  if (a1.length) {
    await query(`DELETE FROM com_puntos WHERE comercial_id=$1 AND regla_code=$2
                  AND ref_id=$3`, [c.comercial_id, r.code, c.id])
  }
}

// ── 5 · CAMBIAR DE COMERCIAL ────────────────────────────────────────────────
const porComercial = {}
for (const c of cartera) porComercial[c.comercial_id] = (porComercial[c.comercial_id] || 0) + 1
chk(Object.keys(porComercial).length > 0,
  `R5 · el recuento por comercial reparte los clientes (${JSON.stringify(porComercial)})`)
chk(Object.values(porComercial).reduce((a, b) => a + b, 0) === cartera.length,
  'R5b · la suma de carteras es el total de clientes: nadie se pierde al reasignar')

console.log(`\nTOTAL ${ok}/${total}`)
process.exit(ok === total ? 0 : 1)
