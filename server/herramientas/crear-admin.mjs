// Crea el administrador inicial.
//
// ─────────────────────────────────────────────────────────────────────────────
//
// POR QUÉ EXISTE
//
// Cuando la base está vacía y no hay `ADMIN_PASSWORD` en el entorno, la
// aplicación avisa de que no hay ningún usuario y dice:
//
//     Crea el primero con: ADMIN_PASSWORD=... npm run crear-admin
//
// Ese comando no existía. El aviso mandaba a un sitio donde no había nada,
// que es la forma más eficaz de que nadie heed el aviso.
//
// ─────────────────────────────────────────────────────────────────────────────
//
// USO
//   ADMIN_PASSWORD='una contraseña larga' npm run crear-admin
//   ADMIN_PASSWORD='...' ADMIN_EMAIL='jefe@fabrica.ml' ADMIN_NAME='Jefe' \
//     npm run crear-admin
//
// Para PGlite local: `PGLITE_DIR=./.pgdata npm run crear-admin`.
//
// ─────────────────────────────────────────────────────────────────────────────

const password = process.env.ADMIN_PASSWORD
const email = process.env.ADMIN_EMAIL || null
const nombre = process.env.ADMIN_NAME || 'Administrador'
const username = process.env.ADMIN_USER || 'admin'

if (!password) {
  console.error('Falta ADMIN_PASSWORD.')
  console.error("  ADMIN_PASSWORD='una contraseña de 8+ letras y números' npm run crear-admin")
  process.exit(1)
}

const { query, one, closeDb } = await import('../src/db/client.js')
const { hashPassword } = await import('../src/security/passwords.js')

try {
  const existe = await one('SELECT id FROM users WHERE lower(username) = lower($1)', [username])
  if (existe) {
    console.error(`El usuario "${username}" ya existe. No se crea otro.`)
    await closeDb()
    process.exit(1)
  }

  const hash = await hashPassword(password)
  const u = await one(
    `INSERT INTO users (username, email, full_name, password_hash, must_change_password, password_changed_at)
     VALUES ($1, $2, $3, $4, TRUE, now()) RETURNING id`,
    [username, email, nombre, hash],
  )
  const rol = await one("SELECT id FROM roles WHERE code = 'ADMIN'")
  if (!rol) throw new Error('El rol ADMIN no existe: la base no está instalada')
  await query('INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1,$2,NULL)', [u.id, rol.id])

  console.log(`  ✓ Administrador "${username}" creado. Debe cambiar la contraseña al entrar.`)
  await closeDb()
  process.exit(0)
} catch (e) {
  console.error(`  ✗ ${e.message}`)
  await closeDb().catch(() => {})
  process.exit(1)
}