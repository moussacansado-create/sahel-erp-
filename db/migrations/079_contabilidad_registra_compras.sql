-- ═══════════════════════════════════════════════════════════════════════════
-- 079 · CONTABILIDAD PUEDE REGISTRAR COMPRAS
-- ═══════════════════════════════════════════════════════════════════════════
--
-- EL AGUJERO
--
-- La matriz de roles daba a ACCOUNTING `purchases:view` y nada más. Podía VER
-- las compras, pero no registrar ninguna: `POST /api/purchases` pide
-- `purchases:create`, y ese permiso no lo tenía nadie salvo ADMIN, que lo
-- tiene todo por definición.
--
-- En la práctica, el único que podía comprar era el administrador. Y el
-- administrador no es quien compra: es quien aprueba. El ciclo de compra
-- (crear → enviar → recibir → anular) lo llevaba a cabo el gerente con su
-- sesión de administrador, saltándose el control de roles por el camino.
--
-- ───────────────────────────────────────────────────────────────────────────
--
-- LO QUE CAMBIA
--
-- ACCOUNTING recibe `purchases:create`, que es lo que le corresponde:
-- contabilidad registra la compra, el administrador la aprueba.
--
-- NO se le da `purchases:edit`. Editar una compra ya enviada es corregir un
-- hecho consumado, y eso es de otros. Los cuatro pasos del ciclo —crear,
-- enviar, recibir, anular— usan `purchases:create`, así que con este permiso
-- contabilidad lleva el ciclo entero.
--
-- ───────────────────────────────────────────────────────────────────────────
--
-- POR QUÉ UNA MIGRACIÓN Y NO SOLO LA SEMILLA
--
-- Porque la semilla solo corre cuando la base se monta o se arranca, y una
-- base que YA EXISTE (la de producción) no se vuelve a sembrar con una matriz
-- nueva: el instalador es idempotente a propósito, para no tocar los datos de
-- trabajo de una base ya montada.
--
-- Esto es una migración nueva, que es lo que se hace con una migración
-- aplicada. Es idempotente: aplicarla dos veces no cambia nada.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM roles r, permissions p
 WHERE r.code = 'ACCOUNTING'
   AND p.module = 'purchases'
   AND p.action = 'create'
ON CONFLICT DO NOTHING;

-- ── Comprobación ───────────────────────────────────────────────────────────
--
-- Lo que dice el papel, comprobado en la BASE. Si esto no cuadra, la
-- migración se para aquí.

DO $$
DECLARE
  tiene int;
BEGIN
  SELECT count(*) INTO tiene
    FROM role_permissions rp
    JOIN roles r       ON r.id = rp.role_id
    JOIN permissions p ON p.id = rp.permission_id
   WHERE r.code = 'ACCOUNTING'
     AND p.module = 'purchases'
     AND p.action = 'create';

  IF tiene <> 1 THEN
    RAISE EXCEPTION 'ACCOUNTING tiene % permisos purchases:create; se esperaba exactamente 1.', tiene;
  END IF;

  RAISE NOTICE 'Contabilidad puede registrar compras.';
END $$;
