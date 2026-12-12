-- 080 · FEFO CON ORDEN DETERMINISTA
--
-- ─────────────────────────────────────────────────────────────────────────────
--
-- EL PROBLEMA
--
-- La vista `v_fefo_candidates` numera los lotes de un artículo con:
--
--   ROW_NUMBER() OVER (PARTITION BY l.item_id
--                      ORDER BY l.expiry_date NULLS LAST, l.received_at)
--
-- ese `received_at` es `DEFAULT now()`, y `now()` es la MARCA DE TIEMPO DE LA
-- TRANSACCIÓN, no la del reloj. Todos los lotes que entran en la misma
-- transacción tienen el MISMO `received_at`.
--
-- ¿Y qué significa eso? Que el desempate no existe: cuando dos lotes caducan
-- el mismo día y entraron en la misma transacción, el orden en que PostgreSQL
-- los devuelve NO está determinado. Lo mismo con PGlite, pero distinto: los
-- dos motores ordenan esos lotes de forma diferente.
--
-- POR QUÉ IMPORTA
--
-- `priority` es el ORDEN de consumo: es la vista que decide qué lote se gasta
-- primero. Si ese orden cambia entre ejecuciones, cambian:
--
--   · el número de salidas que se pueden servir con el stock que hay;
--   · el lote que aparece agotado en el mensaje de error;
--   · el libro de movimientos, y con él la trazabilidad.
--
-- No es un problema teórico: se vio en las pruebas, que con PostgreSQL de
-- verdad y con PGlite daban resultados distintos sobre la MISMA base.
--
-- LA SOLUCIÓN
--
-- Un desempate final y estable: el identificador del lote. El orden de
-- consumo deja de depender del motor, del plan de consulta o de un VACUUM.
--
-- Para los lotes con la misma caducidad y la misma entrada, el orden por `id`
-- es tan arbitrario como el que había, pero AHORA ES SIEMPRE EL MISMO:
-- reproducible, que es lo que necesita un libro de existencias.
--
-- ─────────────────────────────────────────────────────────────────────────────
--
-- POR QUÉ ES UNA MIGRACIÓN NUEVA Y NO UN CAMBIO EN LA 007
--
-- Porque la 007 ya está aplicada, y las migraciones aplicadas son
-- inmutables: el migrador comprueba el checksum y se niega a arrancar si una
-- cambia. Se corrige con una migración nueva, que es la norma del proyecto.
--
-- `CREATE OR REPLACE VIEW` deja la vista exactamente igual de forma: mismos
-- nombres, mismos tipos y mismo orden de columnas. Solo cambia por qué se
-- desempata.
--
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW v_fefo_candidates AS
SELECT
  l.id AS lot_id,
  l.code,
  l.item_id,
  i.sku,
  i.name AS item_name,
  l.qty_available,
  l.unit_id,
  l.expiry_date,
  l.received_at,
  l.status,
  ROW_NUMBER() OVER (PARTITION BY l.item_id
                     ORDER BY l.expiry_date NULLS LAST, l.received_at, l.id) AS priority,
  CASE
    WHEN l.expiry_date IS NULL THEN 'Sin caducidad'
    WHEN l.expiry_date <= now() THEN 'CADUCADO'
    WHEN l.expiry_date <= now() + interval '30 days' THEN 'Caduca en menos de 30 días'
    WHEN l.expiry_date <= now() + interval '90 days' THEN 'Caduca en menos de 90 días'
    ELSE 'Caduca más adelante'
  END AS expiry_reason
FROM lots l
JOIN items i ON i.id = l.item_id
WHERE l.status = 'ACTIVE' AND l.qty_available > 0;
