/**
 * Aplicación HTTP.
 *
 * Se construye aparte del arranque para que las pruebas puedan levantarla sin
 * abrir un puerto: `createApp()` devuelve el objeto Express y cada prueba
 * decide qué hace con él.
 */

import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cabeceras, cors, limiteGeneral, asincrono } from './http/middlewares.js'
import { manejadorDeErrores, noEncontrado } from './http/errores.js'
import { query } from './db/client.js'
import { arrancarSincronizacion } from './core/sincronizacion.js'
import authRoutes from './modules/auth/rutas.js'
import usuariosRoutes from './modules/usuarios/rutas.js'
import configRoutes from './modules/config/rutas.js'
import catalogoRoutes from './modules/catalogo/rutas.js'
import inventarioRoutes from './modules/inventario/rutas.js'
import produccionRoutes from './modules/produccion/rutas.js'
import albaranesRoutes from './modules/albaranes/rutas.js'
import ventasRoutes from './modules/ventas/rutas.js'
import comprasRoutes from './modules/compras/rutas.js'
import comercialesRoutes from './modules/comerciales/rutas.js'
import comisionesRoutes from './modules/comisiones/rutas.js'
import syncRoutes from './modules/sync/rutas.js'
import { requiereSesion } from './security/permisos.js'

/**
 * ¿Contesta la base de datos?
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ HAY UN RELOJ DE TRES SEGUNDOS
 *
 * Una comprobación de salud que se queda colgada es peor que ninguna: el
 * vigilante espera, Render espera, y nadie recibe el aviso. Por eso la
 * pregunta tiene fecha de caducidad: a los tres segundos, la respuesta es
 * «no contesta» y se sigue.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ NO SE DEJA LA RECHAZ SUELTA
 *
 * La consulta a la base se queda pendiente si la base está caída: el pool
 * intenta abrir conexión y espera su propio tiempo de espera. Si esa promesa
 * terminara en un rechazo SIN que nadie lo atendiera, Node lo trataría como un
 * error no capturado y tumbaría el proceso entero —por una comprobación de
 * salud que solo quería preguntar.
 *
 * Por eso la promesa lleva su propio manejador de error: pierde o gana, pero
 * no se queda un rechazo por el camino.
 *
 * @param {number} limiteMs  Cuánto se espera antes de rendirse.
 * @returns {Promise<boolean>}
 */
async function baseContesta(limiteMs = 3000) {
  let temporizador
  const tiempo = new Promise((resolver) => {
    temporizador = setTimeout(() => resolver(false), limiteMs)
  })
  try {
    const consulta = query('SELECT 1').then(() => true, () => false)
    return await Promise.race([consulta, tiempo])
  } finally {
    clearTimeout(temporizador)
  }
}

export function createApp(opciones = {}) {
  const app = express()

  app.disable('x-powered-by')
  app.set('trust proxy', 1)   // para que req.ip sea la real detrás del proxy

  app.use(cabeceras())
  app.use(cors())

  app.use(express.json({ limit: '1mb' }))
  app.use(limiteGeneral())

  // ── VIVO ──────────────────────────────────────────────────────────────
  //
  // El proceso responde. No mira la base a propósito: para saber si el
  // PROGRAMA está en pie, sin que un problema de base lo disimule.
  app.get('/api/health/live', (_req, res) => {
    res.json({ ok: true, service: 'cleansahel-erp', time: new Date().toISOString() })
  })

  // ── PREPARADO ───────────────────────────────────────────────────────────
  //
  // Esto es lo que mira Render (`healthCheckPath`) y lo que mira el vigilante.
  //
  // Antes contestaba `ok` sin mirar nada. Un servicio con la base caida
  // seemed perfecto: la página de salud decía que todo iba bien mientras el
  // ERP no devolvía ni un cliente. Y como la salud era siempre verde, Render
  // no reiniciaba nada y nadie se enteraba de nada.
  //
  // Ahora la salud mira la BASE de verdad. Si la base no contesta, se
  // contesta 503, Render reinicia el servicio y el vigilante avisa. Que es
  // justamente lo que se pidió: que la aplicación se recupere sola y que
  // salte una alerta cuando algo deje de funcionar.
  //
  // No dice cuántos usuarios hay ni qué contiene la base: solo si contesta.
  app.get('/api/health', asincrono(async (_req, res) => {
    const base = await baseContesta()
    if (!base) {
      return res.status(503).json({
        ok: false,
        service: 'cleansahel-erp',
        base: 'no-contesta',
        time: new Date().toISOString(),
      })
    }
    res.json({
      ok: true,
      service: 'cleansahel-erp',
      base: 'ok',
      time: new Date().toISOString(),
    })
  }))

  app.use('/api', authRoutes)
  app.use('/api/sync', syncRoutes)
  app.use('/api', usuariosRoutes)
  app.use('/api', configRoutes)
  //
  // COMPRAS ANTES QUE CATÁLOGO, y no es capricho.
  //
  // Compras expone `/suppliers/compras` (la ficha de compras de un proveedor) y
  // catálogo expone `/suppliers/:id` (el maestro). Express prueba en orden, así
  // que con catálogo primero, `/suppliers/compras` lo cogía la ruta del maestro,
  // intentaba hacer `Number('compras')` y devolvía un 22P02 —«Formato de dato
  // inválido»— que no señalaba el origen ni por un pelo.
  //
  // Lo LITERAJO de Express manda: primero en `app.use`, primero gana. Los
  // parámetros con nombre no tienen prioridad sobre los literales, hay que
  // registrar el más específico antes.
  app.use('/api', comprasRoutes)
  app.use('/api', catalogoRoutes)
  app.use('/api', inventarioRoutes)
  app.use('/api', produccionRoutes)
  app.use('/api', albaranesRoutes)
  app.use('/api', ventasRoutes)
    // Comerciales después de ventas: define `/zonas`, que el reparto también usa.
    app.use('/api', comercialesRoutes)
  app.use('/api', comisionesRoutes)

  // ── Interfaz web ────────────────────────────────────────────────────────
  // Se monta DESPUÉS de /api para que ninguna ruta de la API quede tapada por
  // el enrutado del cliente. historyApiFallback hace que un F5 en
  // /inventario siga encontrando index.html.
  if (opciones.servirInterfaz !== false) {
    const aqui = path.dirname(fileURLToPath(import.meta.url))
    const raiz = path.resolve(aqui, '..', '..', 'web')
    app.use(express.static(raiz, { index: 'index.html', maxAge: 0 }))
    // El F5 de una ruta de la SPA devuelve index.html. Pero `/api` Y SUS
    // HIJOS tienen que devolver JSON siempre, incluido el 404: una ruta de API
    // mal escrita que devuelve la página entera le da a un cliente un 200 con
    // HTML donde esperaba datos, y el error se descubre tres pantallas más
    // abajo, como «no se han podido cargar los datos».
    //
    // El exclusion era `api/` con barra, así que `/api` a secas —sin barra—
    // se colaba y devolvía la aplicación con un 200. Ahora se excluye también
    // el final de cadena.
    app.get(/^\/(?!api(?:\/|$))\w[\w\-./]*$/, (_req, res) => res.sendFile(path.join(raiz, 'index.html')))
  }

  app.use(noEncontrado)
  app.use(manejadorDeErrores)

  // EL SONDEO DE SINCRONIZACION ARRANCA AQUI
  //
  // Y no al importar el modulo de rutas, que es lo que se hacia antes. El
  // sondeo abre la base y pregunta cada 1,5 segundos que ha cambiado; si
  // arranca antes de que el esquema este en pie, pregunta a una base que aun
  // no tiene la tabla de cambios y, ademas, se cruza con el instalador.
  //
  // Aqui la aplicacion ya esta montada, asi que el esquema esta en pie: en
  // produccion, index.js migra antes de llamar a createApp(); en las pruebas,
  // baseDePrueba() monta el esquema antes. Y arrancarSincronizacion() es
  // idempotente: si ya esta sonando, no hace nada.
  arrancarSincronizacion()

  return app
}
