-- ═══════════════════════════════════════════════════════════════════════════
-- 082 · EL CATÁLOGO DE COMERCIALES ANCLADO AL USUARIO DEL ERP
-- ═══════════════════════════════════════════════════════════════════════════
--
-- EL AGUJERO
--
-- El módulo comercial (las tablas `com_*`) guarda en `com_perfiles` quién es
-- cada comercial. Y el ERP guarda al usuario en `users`. La columna que los
-- une, `com_perfiles.user_id`, NO TENÍA CLAVE FORÁNEA.
--
-- Sin clave foránea, la base aceptaba dos cosas que no deberían existir:
--
--   · un comercial FANTASMA: un `com_perfiles` con `user_id = 9999`, un
--     usuario que no existe. Ese comercial sale en los listados, tiene zonas
--     asignadas y se le pueden colgar visitas, objetivos y comisiones, y
--     ningún sitio se queja;
--   · un comercial HUÉRFANO: se borra el usuario del ERP y el perfil sigue
--     ahí, apuntando a un `user_id` que ya no es nadie. El comercial aparece
--     en los rankings y en las asignaciones de zona como si trabajara.
--
-- Y el hueco se nota al borrar: `com_perfiles` NO tiene clave foránea a
-- `users`, así que al borrar un usuario sus clientes y sus pedidos (que
-- apuntan a `com_perfiles` con SET NULL) se quedan sin comercial asignado.
-- El histórico comercial queda apuntando a la nada.
--
-- POR QUÉ NO SE ARREGLA EN EL CÓDIGO
--
-- Porque el vínculo no es una regla de negocio del servidor: es una garantía
-- de que los datos existen. El servidor no puede saber si un `user_id` es
-- real sin mirar la tabla de usuarios, y el servidor no debe hacer eso en
-- cada alta: lo tiene que decir la base. Con clave foránea lo dice.
--
-- LA REGLA
--
-- `com_perfiles.user_id → users(id)`, y con borrado RESTRICT.
--
-- ¿Por qué RESTRICT y no CASCADE, que es lo que usa la tabla gemela del ERP,
-- `commercial_profiles`? Por dos razones, y las dos importan:
--
--   1 · CON CASCADE, BORRAR UN COMERCIAL SE LLEVARÍA SU USUARIO DEL ERP.
--      Y con él, en cascada, sus zonas, sus objetivos, sus puntos y sus
--      visitas, porque esas tablas apuntan a `com_perfiles` con CASCADE. Eso
--      es exactamente lo que el ERP dice que no quiere: la baja de un
--      comercial (`bajaComercial()`, en `core/comerciales.js`) NO borra,
--      marca `is_active = FALSE`, «porque el histórico de visitas y de ventas
--      tiene que seguir ahí». Con CASCADE, un borrado a mano por SQL sí se
--      llevaría ese histórico. No puede ser.
--
--   2 · CON RESTRICT, LA FICHA DE UN COMERCIAL PROTEGE A SU USUARIO. No se
--      puede borrar un usuario del ERP que tiene ficha de comercial sin
--      quitar antes esa ficha, que es justo lo que hay que hacer a mano y con
--      criterio. Y es la misma política que el ERP ya aplica a lo que tiene
--      valor: `payments.collected_by → users` RESTRICT, `cash_movements →
--      users` RESTRICT, `cash_sessions → users` RESTRICT.
--
-- Con la operación de siempre del ERP —`DELETE /api/users/:id` DESACTIVA,
-- no borra (`server/src/modules/usuarios/rutas.js`)— ninguna de las dos
-- reglas estorba en el día a día.
--
-- ─────────────────────────────────────────────────────────────────────────────
--
-- POR QUÉ ES UNA MIGRACIÓN NUEVA
--
-- Porque las migraciones aplicadas son inmutables: el migrador comprueba el
-- checksum y se niega a arrancar si una cambia. Se corrige con una migración
-- nueva, que es la norma del proyecto. (Esta, además, aún no se ha
-- desplegado en ningún sitio.)
--
-- ─────────────────────────────────────────────────────────────────────────────

-- 1 · QUITAR LOS COMERCIALES YA HUÉRFANOS
--
-- Antes de poner la clave foránea hay que dejar la tabla limpia, o la propia
-- migración falla. Se borran los perfiles cuyo usuario ya no existe, y con
-- ellos, en cascada, sus zonas, objetivos, puntos y visitas: es basura
-- inalcanzable, porque nadie puede entrar con ella ni operar con ella.
DELETE FROM com_perfiles cp
 WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = cp.user_id);

-- 2 · ANCLAR EL PERFIL AL USUARIO
--
-- `com_perfiles_user_id_key` (UNIQUE) ya existía: un usuario tiene como
-- mucho un perfil de comercial. Esta clave foránea añade la otra mitad de la
-- garantía: el usuario EXISTE.
ALTER TABLE com_perfiles
  ADD CONSTRAINT com_perfiles_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

-- 3 · PONER AL DÍA LA SUPERFICIE DEL MÓDULO
--
-- `com_superficie` es la documentación viva de qué toca el módulo y de qué
-- NO toca. Con la 082 sus dos filas se quedan anticuadas:
--
--   · `com_perfiles` decía «user_id sin clave foránea». A partir de aquí es
--     mentira: la clave foránea existe, y precisamente por eso se actualiza
--     la fila, para que quien lea la tabla no se fíe de una nota vieja.
--   · `com_visitas` hablaba de un `customer_id` que no existe. La visita se
--     enlaza con el PEDIDO (`pedido_id → sales_orders.id`), y ese enlace ya
--     es de solo lectura.
--
-- Y se añaden dos filas que el módulo sí tocaba y no declaraba:
-- `customers` (las incidencias y los seguimientos apuntan al cliente) y
-- `currencies` (las comisiones se guardan en una moneda). Las dos, de SOLO
-- LECTURA: el módulo lee del ERP, no escribe.
UPDATE com_superficie
   SET que_toca = 'El comercial. user_id con clave foránea a users.id, borrado restringido (migración 082).'
 WHERE tabla = 'com_perfiles';

UPDATE com_superficie
   SET que_toca = 'Visitas. pedido_id con clave foránea a sales_orders.id, de solo lectura.'
 WHERE tabla = 'com_visitas';

-- `com_superficie` no tiene una restricción UNIQUE sobre `tabla`, así que
-- `ON CONFLICT` no sirve de nada aquí: el candado es un `WHERE NOT EXISTS`.
INSERT INTO com_superficie (tabla, toca_erp, que_toca)
SELECT 'customers', true, 'SOLO LECTURA: el cliente de la incidencia y del seguimiento. Nunca se escribe.'
 WHERE NOT EXISTS (SELECT 1 FROM com_superficie WHERE tabla = 'customers');

INSERT INTO com_superficie (tabla, toca_erp, que_toca)
SELECT 'currencies', true, 'SOLO LECTURA: la moneda de la comisión. Nunca se escribe.'
 WHERE NOT EXISTS (SELECT 1 FROM com_superficie WHERE tabla = 'currencies');
