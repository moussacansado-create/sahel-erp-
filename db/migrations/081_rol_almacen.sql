-- ═══════════════════════════════════════════════════════════════════════════
-- 081 · EL ROL DE ALMACÉN: QUIÉN RECIBE Y QUIÉN AJUSTA
-- ═══════════════════════════════════════════════════════════════════════════
--
-- EL AGUJERO
--
-- Recibir mercancía y ajustar existencias son dos operaciones que hay que hacer
-- CADA DÍA, en la puerta de la fábrica, con el albarán del proveedor en la
-- mano. Y las dos las pedía el servidor:
--
--   · registrar una recepción  →  `inventory:create`   (`permisoRecepcion`)
--   · hacer un ajuste          →  `inventory:edit`     (`editarInventario`)
--
-- ¿Y quién los tenía? ADMIN y nadie más. Ni producción, ni reparto, ni
-- contabilidad, ni caja.
--
-- Eso convertía el almacén en cosa del administrador: o entraba el
-- administrador a registrar la mercancía, o el almacén apuntaba las entradas
-- en un papel y las metía alguien después. Lo primero es uniproceso —nadie
-- más puede Receiving mientras él está en otra cosa—. Y lo segundo es perder
-- la trazabilidad: el movimiento entra días después y con la fecha en que se
-- metió, no con la fecha en que llegó el camión.
--
-- LA DECISIÓN
--
-- Del responsable del ERP, 12 de diciembre de 2026:
--
--   «Recepción de mercancía y ajustes de stock: ADMIN y responsables de
--    almacén expresamente autorizados, con registro de cada movimiento.»
--
-- O sea: un rol de almacén, con LO JUSTO para recibir y ajustar, que se
-- concede a quien lo deba llevar y a nadie más. «Expresamente autorizados»
-- significa exactamente eso: el permiso existe, pero hay que darlo.
--
-- ─────────────────────────────────────────────────────────────────────────────
--
-- POR QUÉ UN ROL Y NO DAR PERMISOS SUELTOS A LA GENTE
--
-- Porque los permisos se dan a un ROL, no a una persona. Si el almacén lo
-- llevan tres personas, las tres llevan el rol, y cuando mañana una se va,
-- se le quita el rol a ella y no hay que acordarse de qué permisos tenía
-- sueltas.
--
-- Y un rol nuevo es auditable: se ve en la matriz, se puede comparar con los
-- demás y se puede auditar («¿quién podía ajustar existencias?») con una
-- consulta.
--
-- ─────────────────────────────────────────────────────────────────────────────
--
-- EL REGISTRO DE CADA MOVIMIENTO
--
-- Este rol NO abre una vía nueva: las entradas y los ajustes ya pasaban por
-- `moverStock()`, que escribe el movimiento en `stock_movements` (la
-- historia completa e inmutable: lote, cantidad, artículo, unidad y quién lo
-- hizo), y por `auditar()`, que escribe en `audit_log`.
--
-- Lo que cambia es QUIÉN puede hacerlo, y por eso ahora hay dos cosas que
-- mirar cuando alguien pregunta «¿por qué el lote X está en 40?»:
--
--   · `stock_movements`  →  qué pasó, cuándo y quién lo hizo.
--   · `audit_log`        →  quién pidió el ajuste y por qué.
--
-- ─────────────────────────────────────────────────────────────────────────────
--
-- QUÉ LLEVA ESTE ROL
--
--   · `inventory:view`    — ver las existencias y el panel del almacén
--   · `inventory:create`  — registrar la recepción
--   · `inventory:edit`    — los ajustes
--   · `lots:view`         — ver los lotes y su libro de movimientos
--   · catálogo en lectura — para saber QUÉ está entrando y de quién
--   · `dashboard`, `alerts`, `history` en lectura
--
-- Y QUÉ NO LLEVA, Y POR QUÉ (por lista, no por «todo menos», que esconde
-- dentro lo que se invente el próximo permiso):
--
--   · compras: es trabajo de contabilidad (la migración 079 se lo dio a
--     ACCOUNTING y se lo quitó a ADMIN como tarea, no como privilegio)
--   · producción: es trabajo de producción
--   · ventas, caja, reparto, usuarios y permisos: ni de broma
--
-- ─────────────────────────────────────────────────────────────────────────────
--
-- POR QUÉ ES UNA MIGRACIÓN NUEVA Y NO UN CAMBIO EN LA SEMILLA
--
-- Porque la semilla solo corre cuando se monta la base desde cero, y esta
-- base ya está montada. Y porque las migraciones aplicadas son inmutables: el
-- migrador comprueba el checksum y se niega a arrancar si una cambia. Se
-- corrige con una migración nueva, que es la norma del proyecto.
--

-- ─── 1 · El rol ────────────────────────────────────────────────────────────

INSERT INTO roles (code, name, is_system)
VALUES ('ALMACEN', 'Almacén', TRUE)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

-- ─── 2 · Lo que PUEDE ──────────────────────────────────────────────────────
--
-- `ON CONFLICT DO NOTHING` para que aplicarla dos veces no rompa nada.

-- La lectura: el almacén ve el inventario, los lotes, el catálogo (para saber
-- qué entra), el panel, las alertas y el historial.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM roles r, permissions p
 WHERE r.code = 'ALMACEN'
   AND p.action = 'view'
   AND p.module IN ('inventory', 'lots', 'raw_materials', 'packaging',
                    'products', 'dashboard', 'alerts', 'history')
ON CONFLICT DO NOTHING;

-- Y las dos acciones que son SU trabajo. Ni una más.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM roles r, permissions p
 WHERE r.code = 'ALMACEN'
   AND (p.module, p.action) IN (
     ('inventory', 'create'),   -- registrar la recepción
     ('inventory', 'edit')      -- los ajustes
   )
ON CONFLICT DO NOTHING;

-- ─── 3 · Lo que NO puede ───────────────────────────────────────────────────
--
-- Por si la base arrastra permisos de cuando este rol se creó, o si alguien
-- se los dá a mano por error.
--
-- Se borra TODO lo que no esté en la lista de lo que sí puede. La lista es
-- corta y se lee entera, y no hay ningún «todo menos X» que esconda dentro
-- lo que se invente el próximo permiso.
DELETE FROM role_permissions
 WHERE role_id = (SELECT id FROM roles WHERE code = 'ALMACEN')
   AND permission_id NOT IN (
     SELECT id FROM permissions
      WHERE (action = 'view'
             AND module IN ('inventory', 'lots', 'raw_materials', 'packaging',
                            'products', 'dashboard', 'alerts', 'history'))
         OR (module, action) IN (('inventory', 'create'), ('inventory', 'edit'))
   );
