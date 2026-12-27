-- Migration 007: sold-out visibility, table-close guard, unique QR identifiers.

-- 1. Customers can see sold-out items (create_order still refuses to order them).
DROP POLICY IF EXISTS "Public can read available menu items" ON public.menu_items;
DROP POLICY IF EXISTS "Public can read menu items" ON public.menu_items;

CREATE POLICY "Public can read menu items"
  ON public.menu_items FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.stalls s
      WHERE s.id = menu_items.stall_id AND s.is_active = true
    )
    AND (
      menu_items.category_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.menu_categories c
        WHERE c.id = menu_items.category_id AND c.is_active = true
      )
    )
  );

-- 2. A table session cannot be closed while any stall has an unfinished order.
CREATE OR REPLACE FUNCTION public.close_table_session(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_session public.table_sessions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_any_manager() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only an active manager can close a table session'
      USING ERRCODE = '42501';
  END IF;

  -- Locks the session; create_order takes FOR SHARE, so no order can slip in.
  SELECT * INTO v_session
  FROM public.table_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND: Table session does not exist'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_session.is_active THEN
    IF EXISTS (
      SELECT 1 FROM public.orders
      WHERE session_id = p_session_id
        AND status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'READY')
    ) THEN
      RAISE EXCEPTION 'SESSION_HAS_ACTIVE_ORDERS: This table still has open orders (possibly from another stall)'
        USING ERRCODE = '55000';
    END IF;

    UPDATE public.table_sessions
    SET is_active = false,
        closed_at = pg_catalog.now()
    WHERE id = p_session_id
    RETURNING * INTO v_session;
  END IF;

  RETURN jsonb_build_object(
    'session_id', v_session.id,
    'table_id', v_session.table_id,
    'is_active', v_session.is_active,
    'closed_at', v_session.closed_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.close_table_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_table_session(uuid) TO authenticated;

-- 3. Each QR identifier points to exactly one table.
-- If this fails, two rows share a qr_identifier: fix the data and run it again.
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_tables_qr_identifier
  ON public.restaurant_tables (qr_identifier);
