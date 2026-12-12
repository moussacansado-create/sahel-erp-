/**
 * LA BASE SE MONTA DESDE CERO, Y EL SISTEMA DE PERMISOS AGUANTA ESE ARRANQUE.
 *
 * ───────────────────────────────────────────────────────────────────────────
 *
 * POR QUÉ ESTA PRUEBA EXISTE
 *
 * Una base NUEVA no se podia montar. El instalador siembra los permisos en
 * medio de las migraciones —porque el guardián de la 035 necesita que ya
 * exista un comercial— y en ese momento la migración 078, que amplía el CHECK
 * de acciones para admitir `manage`, todavia no se habia aplicado.
 *
 * El resultado era un error que no decia nada de permisos:
 *
 *     new row for relation "permissions" violates check constraint
 *     "permissions_action_check"
 *
 * En la base de producción no se notaba, porque llevaba la 078 aplicada desde
 * antes. Solo fallaba al partir de cero: exactamente lo que hace Render al
 * crear una base nueva.
 *
 * Esta prueba monta una base desde cero y comprueba que:
 *
 *   1. El arranque no revienta.
 *   2. El CHECK admite TODAS las acciones que el código declara.
 *   3. La matriz de permisos está completa.
 *   4. Contabilidad puede registrar compras.
 *
 * ───────────────────────────────────────────────────────────────────────────
 */

process.env.DATABASE_URL = ''
process.env.JWT_SECRET = 'clave-de-pruebas-instalador-suficientemente-larga-1234567890'

const { baseDePrueba, comprobar, seccion, resumen, query, one, closeDb } =
  await import('./banco.js')
const { MODULOS, ACCIONES } = await import('../src/security/permisos.js')

console.log('')
console.log('══════════════════════════════════════════════════════════════')
console.log('  SAHEL ERP · ARRANQUE DE UNA BASE DESDE CERO')
console.log('══════════════════════════════════════════════════════════════')

// Si esto revienta, la prueba falla aqui, que es lo que tiene que pasar:
// la base vacia es el caso que estaba roto.
await baseDePrueba()

seccion('1. El arranque de una base VACÍA no revienta')
{
  const t = await one(
    `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'`)
  comprobar('La base tiene tablas', t.n > 0, `hay ${t.n}`)

  const m = await one('SELECT count(*)::int AS n FROM schema_migrations')
  comprobar('Las migraciones están aplicadas y registradas', m.n > 0, `hay ${m.n}`)

  const roles = await one('SELECT count(*)::int AS n FROM roles')
  comprobar('Los roles del sistema están creados', roles.n > 0, `hay ${roles.n}`)
}

seccion('2. El CHECK de permisos admite TODAS las acciones que declara el código')
{
  const c = await one(
    `SELECT pg_get_constraintdef(oid) AS def
       FROM pg_constraint
      WHERE conrelid = 'permissions'::regclass
        AND conname = 'permissions_action_check'`)
  const definicion = c?.def || ''
  const admitidas = new Set([...definicion.matchAll(/'([^']*)'/g)].map((m) => m[1]))
  const faltan = ACCIONES.filter((a) => !admitidas.has(a))
  comprobar('El CHECK admite todas las acciones declaradas',
    faltan.length === 0, `no admite: ${faltan.join(', ')}`)
}

seccion('3. La matriz de permisos está completa')
{
  const p = await one('SELECT count(*)::int AS c FROM permissions')
  comprobar('Todos los módulos × acciones tienen permiso creado',
    p.c === MODULOS.length * ACCIONES.length,
    `hay ${p.c}, y son ${MODULOS.length} × ${ACCIONES.length}`)

  const conManage = await one(
    `SELECT count(*)::int AS c FROM permissions WHERE action = 'manage'`)
  comprobar('El permiso `manage` existe para todos los módulos',
    conManage.c === MODULOS.length, `hay ${conManage.c} de ${MODULOS.length}`)
}

seccion('4. Contabilidad puede registrar compras')
{
  const r = await one(
    `SELECT EXISTS (
        SELECT 1
          FROM role_permissions rp
          JOIN roles r       ON r.id = rp.role_id
          JOIN permissions p ON p.id = rp.permission_id
         WHERE r.code = 'ACCOUNTING'
           AND p.module = 'purchases'
           AND p.action = 'create'
     ) AS ok`)
  comprobar('ACCOUNTING tiene purchases:create', r.ok === true)

  const ver = await one(
    `SELECT EXISTS (
        SELECT 1
          FROM role_permissions rp
          JOIN roles r       ON r.id = rp.role_id
          JOIN permissions p ON p.id = rp.permission_id
         WHERE r.code = 'ACCOUNTING'
           AND p.module = 'purchases'
           AND p.action = 'view'
     ) AS ok`)
  comprobar('ACCOUNTING conserva purchases:view', ver.ok === true)
}

seccion('5. La regla de no-triplicar sigue viva')
{
  const n = await one('SELECT count(*)::int AS c FROM permissions WHERE module = $1 AND action = $2',
    ['dashboard', 'view'])
  comprobar('No hay permisos duplicados', n.c === 1, `hay ${n.c}`)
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
