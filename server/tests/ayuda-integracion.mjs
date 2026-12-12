/**
 * CÓMO VIVE EL MÓDULO COMERCIAL DENTRO DEL ERP
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTE ARCHIVO EXISTE
 *
 * La comprobación de aislamiento vivía COPIADA en tres ficheros de prueba
 * (la 027, la 028 y las consultas de zonas) y pedía lo mismo: que NO
 * hubiera ninguna clave foránea desde `com_*` hacia el ERP.
 *
 * Eso era una exigencia de diseño de un módulo pensado como pieza aparte:
 * «el módulo comercial se puede quitar del ERP sin tocar el ERP». Y era lo
 * que la 027, la 028 y las consultas de zonas medían, con idéntico texto.
 *
 * LA DIRECCIÓN HA CAMBIADO
 *
 * Del responsable del ERP, 12 de diciembre de 2026:
 *
 *   «Mantener el módulo comercial integrado con el ERP.»
 *
 * O sea: el módulo comercial es PARTE del ERP, no un añadido encima. Sus
 * datos apuntan a propósito a los usuarios, los clientes y los pedidos del
 * ERP. Medir la distancia entre el módulo y el ERP ya no tiene sentido: lo
 * que hay que medir es si esa integración es CORRECTA.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * LO QUE NO SE NEGOCIA: EL MÓDULO NO PUEDE TUMBAR AL ERP
 *
 * Integrados no quiere decir atados en contra. Estas cuatro reglas son las
 * que de verdad importan, y ahora se comprueban con más detalle que antes:
 *
 *   1 · EL ERP NO DEPENDE DEL MÓDULO PARA BORRAR LO SUYO.
 *       Ninguna tabla del ERP puede tener una clave foránea hacia `com_*`
 *       que le impida borrar sus propias filas. Lo único admisible es
 *       SET NULL: si un comercial desaparece, el cliente y el pedido se
 *       quedan sin comercial asignado, pero NO se borran ni se rompen.
 *
 *   2 · EL MÓDULO NO BORRA EN CASCADA NADA DEL ERP.
 *       Que el módulo esté dentro del ERP no le da permiso para arrastrar
 *       usuarios, clientes, pedidos o pagos cuando se borra un comercial.
 *
 *   3 · EL MÓDULO SOLO LEE DEL ERP.
 *       Todo lo que `com_superficie` declara como «toca el ERP» tiene que
 *       ser de SOLO LECTURA. El módulo lee usuarios, clientes y pedidos;
 *       no escribe en ellos.
 *
 *   4 · EL CATÁLOGO DE COMERCIALES ESTÁ ANCLADO AL USUARIO DEL ERP.
 *       `com_perfiles.user_id` tiene que tener clave foránea a `users.id`,
 *       con borrado RESTRICT: un comercial que apunta a un usuario que no
 *       existe es un comercial fantasma, y uno cuyo usuario se fue es un
 *       comercial huérfano que sigue en los rankings como si trabajara.
 *       Y RESTRICT, y no CASCADE, porque al borrar un comercial no se puede
 *       llevar por delante su usuario del ERP ni el histórico de visitas.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTA COMPROBACIÓN ESTÁ EN UN SOLO SITIO
 *
 * Porque estaba en tres, y cuando las tres van bien se puede volver a
 * quedar una atrás. Un solo fichero, tres consumidores: lo que se mide es
 * lo mismo siempre.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ SE USA `pg_constraint` Y NO `information_schema`
 *
 * Porque `information_schema.constraint_column_usage` devuelve las columnas
 * de AMBOS extremos de la clave foránea: la local y la remota. Con solo esa
 * tabla no se sabe cuál es cuál, y una clave foránea INTERNA del módulo
 * (`com_visitas.comercial_id → com_perfiles.id`) se confunde con una que
 * sale del módulo. Lo que las distingue es `pg_constraint`, que guarda la
 * columna local en `conkey` y la remota en `confkey`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Claves foráneas de todo el esquema, con su columna local y la remota. */
const SQL_FKS = `
  SELECT cl.relname AS desde,
         cl2.relname AS hacia,
         a.attname AS col_local,
         a2.attname AS col_remota,
         con.conname AS nombre,
         array_length(con.conkey, 1) AS columnas,
         CASE con.confdeltype
           WHEN 'a' THEN 'NO ACTION'
           WHEN 'r' THEN 'RESTRICT'
           WHEN 'c' THEN 'CASCADE'
           WHEN 'n' THEN 'SET NULL'
           WHEN 'd' THEN 'SET DEFAULT'
           ELSE con.confdeltype::text
         END AS al_borrar
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace AND n.nspname = 'public'
    JOIN pg_class cl2 ON cl2.oid = con.confrelid
    JOIN pg_namespace n2 ON n2.oid = cl2.relnamespace AND n2.nspname = 'public'
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
    JOIN pg_attribute a2 ON a2.attrelid = con.confrelid AND a2.attnum = con.confkey[1]
   WHERE con.contype = 'f'`

/**
 * Comprueba cómo vive el módulo comercial dentro del ERP.
 *
 * @param {{ok: (t: string, extra?: string) => void,
 *          mal: (t: string, extra?: string) => void}} callbacks
 * @param {(sql: string) => Promise<any[]>} query  Consulta a la base
 */
export async function comprobarIntegracionComercial({ ok, mal }, query) {
  const fks = await query(SQL_FKS)

  // ─── 0 · NINGUNA CLAVE FORÁNEA COMPUESTA QUE SE ESCAPE DE ESTA MIRADA ─────
  const compuestas = fks.filter((f) => Number(f.columnas) > 1)
  if (compuestas.length === 0) {
    ok(`${fks.length} claves foráneas en el esquema, todas de una columna`)
  } else {
    for (const f of compuestas) {
      mal(`${f.desde} → ${f.hacia}: clave foránea de ${f.columnas} columnas, y esta comprobación solo mira de una en una`)
    }
  }

  // ─── 1 · EL ERP NO DEPENDE DEL MÓDULO PARA BORRAR LO SUYO ─────────────────
  const desdeErp = fks.filter((f) => !f.desde.startsWith('com_') && f.hacia.startsWith('com_'))
  const rigidas = desdeErp.filter((f) => f.al_borrar !== 'SET NULL')
  if (rigidas.length === 0) {
    ok(`el ERP no depende del módulo para borrar lo suyo: ${desdeErp.length} claves foráneas hacia com_*, todas con SET NULL`,
       desdeErp.map((f) => `${f.desde}.${f.col_local}`).join(', '))
  } else {
    for (const f of rigidas) {
      mal(`el ERP espera al módulo: ${f.desde}.${f.col_local} → com_${f.hacia} con ${f.al_borrar}, y al borrar se rompe`)
    }
  }

  // ─── 2 · EL MÓDULO NO BORRA EN CASCADA NADA DEL ERP ──────────────────────
  const desdeModulo = fks.filter((f) => f.desde.startsWith('com_') && !f.hacia.startsWith('com_'))
  const cascadas = desdeModulo.filter((f) => f.al_borrar === 'CASCADE')
  if (cascadas.length === 0) {
    ok(`el módulo no borra en cascada nada del ERP: ${desdeModulo.length} claves foráneas hacia el ERP, ninguna en CASCADE`,
       desdeModulo.map((f) => `${f.desde}.${f.col_local} → ${f.hacia}`).join(', '))
  } else {
    for (const f of cascadas) {
      mal(`borrar un comercial puede borrar ${f.hacia} del ERP (CASCADE desde com_${f.desde}.${f.col_local})`)
    }
  }

  // ─── 3 · EL MÓDULO SOLO LEE DEL ERP ──────────────────────────────────────
  const superficie = await query(
    'SELECT tabla, toca_erp, que_toca FROM com_superficie ORDER BY toca_erp DESC, tabla')
  const tocadas = superficie.filter((s) => s.toca_erp)
  const queEscriben = tocadas.filter((s) => !/SOLO LECTURA/i.test(String(s.que_toca || '')))
  if (queEscriben.length === 0) {
    ok(`la superficie declara ${superficie.length} tablas: ${tocadas.length} del ERP, todas de SOLO LECTURA`,
       tocadas.map((e) => `${e.tabla}`).join(', '))
  } else {
    for (const e of queEscriben) {
      mal(`com_superficie dice que ${e.tabla} se toca, pero no lo declara como SOLO LECTURA`)
    }
  }

  // ─── 4 · EL CATÁLOGO DE COMERCIALES ANCLADO AL USUARIO DEL ERP ──────────
  const anclaje = fks.filter((f) => f.desde === 'com_perfiles' && f.hacia === 'users' && f.col_local === 'user_id')
  if (anclaje.length === 1) {
    ok(`com_perfiles.user_id está anclado a users.id (${anclaje[0].al_borrar}): no hay comerciales sin usuario`)
    if (anclaje[0].al_borrar !== 'RESTRICT') {
      mal(`com_perfiles.user_id se borra en ${anclaje[0].al_borrar}: tiene que ser RESTRICT, para que borrar un comercial no se lleve su usuario ni el histórico de visitas`)
    }
  } else {
    mal(`com_perfiles.user_id NO tiene clave foránea a users.id (${anclaje.length} encontradas): se pueden dar de alta comerciales fantasma`)
  }

  const huerfanos = await query(
    'SELECT count(*)::int AS n FROM com_perfiles cp WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = cp.user_id)')
  if (Number(huerfanos?.[0]?.n ?? 0) === 0) {
    ok('ningún comercial apunta a un usuario que no existe')
  } else {
    mal(`${huerfanos[0].n} comerciales apuntan a usuarios que no existen`)
  }

  return { fks, desdeErp, desdeModulo, superficie }
}
