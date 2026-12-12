// El canal de sincronización. Server-Sent Events, no WebSocket: el tráfico es
// de una sola dirección, es HTTP de verdad, atraviesa proxys sin que haya que
// negociar nada y reconecta solo. Un WebSocket aquí sería más grueso y no
// aportaría nada, porque el móvil nunca manda por el canal: manda por la API.
import { Router } from 'express'
import { requiereSesion } from '../../security/permisos.js'
import { query, one } from '../../db/client.js'
import { alCambiar } from '../../core/sincronizacion.js'

const router = Router()
const auth = requiereSesion({ query, one })

router.get('/stream', auth, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',   // para que un proxy no se trague el flujo
  })
  res.write('retry: 3000\n\n')   // reconexión en 3 s si se cae la red

  const mandar = ({ tablas }) => {
    res.write(`event: cambio\ndata: ${JSON.stringify({ tablas })}\n\n`)
  }
  res.write(`event: listo\ndata: ${JSON.stringify({ ok: true })}\n\n`)

  const quitar = alCambiar(mandar)
  // Latido: sin esto, un móvil en una red móvil que se queda callada sin
  // decir nada puede estar pensando que la conexión sigue viva cuando ya no.
  const latido = setInterval(() => res.write(': latido\n\n'), 25000)

  req.on('close', () => { clearInterval(latido); quitar() })
})

router.get('/estado', auth, async (req, res) => {
  const f = await query('select coalesce(max(id), 0) as m, count(*)::int as n from cambios')
  res.json({ ok: true, cambios: f[0].m, ventana: f[0].n })
})

// EL SONDEO NO ARRANCA AQUI
//
// Antes esta linea estaba en el modulo, y el modulo se carga al importar
// app.js. O sea: el sondeo arrancaba al IMPORTAR la aplicacion, antes de que
// el instalador hubiera migrado la base.
//
// Dos cosas salian mal de ahi:
//
//   1. En un despliegue, el sondeo preguntaba «que cambios hay» a una base que
//      todavia no tenia la tabla de cambios. Ruido en el arranque.
//
//   2. Peor: abria la conexion mientras el instalador estaba migrando. Con
//      PGlite, eso son dos servidores PostgreSQL sobre la misma carpeta, y se
//      pisan el catalogo. Una creaba la tabla y la otra no la veia: la
//      siguiente consulta decia «relation schema_migrations does not exist».
//      Era la causa de que las pruebas se fallasen al azar, una vez si y otra
//      no.
//
// Ahora el sondeo arranca en createApp(), que es cuando la aplicacion ya
// esta montada y el esquema esta en pie: en produccion, index.js migra antes
// de llamar a createApp(); en las pruebas, baseDePrueba() monta el esquema
// antes.
export default router
