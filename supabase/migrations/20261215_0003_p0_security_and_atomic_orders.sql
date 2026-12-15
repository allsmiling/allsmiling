-- ==============================================================================
-- 兜笑了 All Smiling — P0 資安與原子交易強化 Migration
-- Migration: 20261215_0003_p0_security_and_atomic_orders.sql
--
-- 包含項目：
-- 1. 跨實例分散式限流表 (public.rate_limits) + check_rate_limit() RPC
-- 2. 原子化下單與防超賣扣庫存交易 RPC (public.create_order_atomic)
-- 3. 修復 cancel_order_and_restore_stock()：fail-closed 權限檢查＋依快照正確恢復預購/現貨
-- 4. 資料庫 Trigger：禁止將已取消 (cancelled)／已逾期 (expired) 訂單改回有效狀態
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. 分散式速率限制表 (僅限 service_role 透過 RPC 存取)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limits (
  bucket_key TEXT NOT NULL,
  hit_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_key_time
  ON public.rate_limits (bucket_key, hit_at DESC);

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_key TEXT,
  p_limit INT,
  p_window_seconds INT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cutoff TIMESTAMPTZ := NOW() - make_interval(secs => p_window_seconds);
  v_count INT;
BEGIN
  -- 清除此 key 已過期的紀錄
  DELETE FROM public.rate_limits
  WHERE bucket_key = p_key AND hit_at < v_cutoff;

  SELECT COUNT(*)::INT INTO v_count
  FROM public.rate_limits
  WHERE bucket_key = p_key AND hit_at >= v_cutoff;

  IF v_count >= p_limit THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.rate_limits (bucket_key, hit_at)
  VALUES (p_key, NOW());

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) TO service_role;

-- ------------------------------------------------------------------------------
-- 2. 防止已取消／逾期訂單被改回有效狀態（避免庫存重複回補膨脹）
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_reopen_cancelled_order()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status IN ('cancelled', 'expired') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION '已取消或逾期的訂單庫存已回補，不可直接改回有效狀態，請建立新訂單。';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_reopen_cancelled_order ON public.orders;
CREATE TRIGGER trg_prevent_reopen_cancelled_order
  BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_reopen_cancelled_order();

-- ------------------------------------------------------------------------------
-- 3. 修復 cancel_order_and_restore_stock()：fail-closed 權限 ＋ 預購完售正確恢復 preorder
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_order_and_restore_stock(
  p_order_id UUID,
  p_new_status TEXT DEFAULT 'cancelled'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_status TEXT;
BEGIN
  IF p_new_status NOT IN ('cancelled', 'expired') THEN
    RAISE EXCEPTION 'Invalid target status: %', p_new_status;
  END IF;

  -- Fail-closed：非 service_role 一律必須通過管理員白名單
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin access required';
  END IF;

  SELECT status INTO v_current_status
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF v_current_status IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_current_status IN ('cancelled', 'expired') THEN
    RETURN FALSE;
  END IF;

  UPDATE public.products p
  SET
    stock = p.stock + oi.qty_sum,
    status = CASE
      WHEN p.status = 'sold_out' AND (p.stock + oi.qty_sum) > 0 THEN
        CASE WHEN oi.has_preorder THEN 'preorder' ELSE 'in_stock' END
      ELSE p.status
    END
  FROM (
    SELECT
      product_id,
      SUM(quantity)::INT AS qty_sum,
      BOOL_OR(product_status_snapshot = 'preorder') AS has_preorder
    FROM public.order_items
    WHERE order_id = p_order_id AND product_id IS NOT NULL
    GROUP BY product_id
  ) oi
  WHERE p.id = oi.product_id;

  UPDATE public.orders
  SET status = p_new_status
  WHERE id = p_order_id;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_order_and_restore_stock(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_order_and_restore_stock(UUID, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4. 原子化下單 RPC（鎖定商品列 → 防超賣扣庫存 → 寫入 orders ＋ order_items）
--    任一步驟失敗即由 PostgreSQL 自動完整回滾，絕不留空單或錯扣庫存
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_order_no TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_line_name TEXT,
  p_customer_email TEXT,
  p_shipping_method TEXT,
  p_payment_method TEXT,
  p_shipping_postal_code TEXT,
  p_shipping_city TEXT,
  p_shipping_district TEXT,
  p_shipping_address TEXT,
  p_invoice_type TEXT,
  p_invoice_tax_id TEXT,
  p_invoice_title TEXT,
  p_customer_note TEXT,
  p_items JSONB -- [{ "product_id": "uuid", "quantity": 2, "custom_note": "" }]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.store_settings%ROWTYPE;
  v_total_qty INT := 0;
  v_subtotal INT := 0;
  v_shipping_fee INT := 0;
  v_total_amount INT := 0;
  v_order_id UUID;
  v_expires_at TIMESTAMPTZ;
  v_prod RECORD;
  v_req RECORD;
  v_need_qty INT;
  v_item JSONB;
  v_result_items JSONB := '[]'::JSONB;
BEGIN
  -- 1. 讀取商店設定
  SELECT * INTO v_settings FROM public.store_settings WHERE id = 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STORE_SETTINGS_MISSING';
  END IF;

  IF v_settings.is_paused THEN
    RAISE EXCEPTION 'STORE_PAUSED:%', COALESCE(v_settings.pause_message, '工作室目前暫停接單中。');
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_ITEMS';
  END IF;

  -- 2. 驗證總件數上限
  SELECT COALESCE(SUM((elem ->> 'quantity')::INT), 0)::INT
  INTO v_total_qty
  FROM jsonb_array_elements(p_items) AS elem;

  IF v_total_qty <= 0 OR v_total_qty > v_settings.max_total_qty_per_order THEN
    RAISE EXCEPTION 'MAX_TOTAL_QTY:%', v_settings.max_total_qty_per_order;
  END IF;

  -- 3. 建立交易內暫存快照表（保留扣庫存前的原始狀態，避免預購售罄後快照誤判為現貨）
  CREATE TEMP TABLE IF NOT EXISTS tmp_order_prod_snap (
    product_id UUID PRIMARY KEY,
    title TEXT NOT NULL,
    price INT NOT NULL,
    orig_status TEXT NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE TABLE tmp_order_prod_snap;

  -- 依固定商品 ID 順序加行鎖（防死鎖、防競態超賣）並逐項原子扣庫存
  FOR v_req IN
    SELECT
      (elem ->> 'product_id')::UUID AS product_id,
      SUM((elem ->> 'quantity')::INT)::INT AS total_need
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'product_id')::UUID
    ORDER BY (elem ->> 'product_id')::UUID
  LOOP
    v_need_qty := v_req.total_need;

    IF v_need_qty <= 0 OR v_need_qty > v_settings.max_qty_per_item THEN
      RAISE EXCEPTION 'MAX_ITEM_QTY:%', v_settings.max_qty_per_item;
    END IF;

    SELECT id, title, price, stock, status
    INTO v_prod
    FROM public.products
    WHERE id = v_req.product_id
    FOR UPDATE;

    IF NOT FOUND OR v_prod.status NOT IN ('in_stock', 'preorder') THEN
      RAISE EXCEPTION 'PRODUCT_UNAVAILABLE';
    END IF;

    IF v_prod.stock < v_need_qty THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', v_prod.title, v_prod.stock;
    END IF;

    INSERT INTO tmp_order_prod_snap (product_id, title, price, orig_status)
    VALUES (v_prod.id, v_prod.title, v_prod.price, v_prod.status);

    UPDATE public.products
    SET
      stock = stock - v_need_qty,
      status = CASE WHEN (stock - v_need_qty) = 0 THEN 'sold_out' ELSE status END
    WHERE id = v_prod.id;
  END LOOP;

  -- 4. 以資料庫真實售價計算小計與運費
  SELECT COALESCE(SUM(s.price * (elem ->> 'quantity')::INT), 0)::INT
  INTO v_subtotal
  FROM jsonb_array_elements(p_items) AS elem
  JOIN tmp_order_prod_snap s ON s.product_id = (elem ->> 'product_id')::UUID;

  IF v_subtotal >= v_settings.free_shipping_threshold THEN
    v_shipping_fee := 0;
  ELSIF p_shipping_method = '711_myship' THEN
    v_shipping_fee := v_settings.shipping_fee_711;
  ELSIF p_shipping_method = 'fami_good' THEN
    v_shipping_fee := v_settings.shipping_fee_fami;
  ELSE
    v_shipping_fee := v_settings.shipping_fee_post;
  END IF;

  v_total_amount := v_subtotal + v_shipping_fee;
  v_expires_at := NOW() + make_interval(hours => v_settings.hold_hours);

  -- 5. 寫入訂單主表
  INSERT INTO public.orders (
    order_no,
    status,
    customer_name,
    customer_phone,
    customer_line_name,
    customer_email,
    shipping_method,
    shipping_postal_code,
    shipping_city,
    shipping_district,
    shipping_address,
    payment_method,
    invoice_type,
    invoice_tax_id,
    invoice_title,
    subtotal,
    shipping_fee,
    total_amount,
    customer_note,
    expires_at
  )
  VALUES (
    p_order_no,
    'pending_confirm',
    p_customer_name,
    p_customer_phone,
    COALESCE(p_customer_line_name, ''),
    COALESCE(p_customer_email, ''),
    p_shipping_method,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_postal_code ELSE NULL END,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_city ELSE NULL END,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_district ELSE NULL END,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_address ELSE NULL END,
    p_payment_method,
    p_invoice_type,
    CASE WHEN p_invoice_type = 'three_part' THEN p_invoice_tax_id ELSE NULL END,
    CASE WHEN p_invoice_type = 'three_part' THEN p_invoice_title ELSE NULL END,
    v_subtotal,
    v_shipping_fee,
    v_total_amount,
    COALESCE(p_customer_note, ''),
    v_expires_at
  )
  RETURNING id INTO v_order_id;

  -- 6. 寫入訂單明細（與主單同在單一交易內，若失敗整筆交易自動回滾）
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    SELECT product_id AS id, title, price, orig_status AS status
    INTO v_prod
    FROM tmp_order_prod_snap
    WHERE product_id = (v_item ->> 'product_id')::UUID;

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_title,
      product_status_snapshot,
      unit_price,
      quantity,
      custom_note
    )
    VALUES (
      v_order_id,
      v_prod.id,
      v_prod.title,
      CASE WHEN v_prod.status = 'preorder' THEN 'preorder' ELSE 'in_stock' END,
      v_prod.price,
      (v_item ->> 'quantity')::INT,
      LEFT(TRIM(COALESCE(v_item ->> 'custom_note', '')), 120)
    );

    v_result_items := v_result_items || jsonb_build_object(
      'title', v_prod.title,
      'unitPrice', v_prod.price,
      'quantity', (v_item ->> 'quantity')::INT,
      'customNote', LEFT(TRIM(COALESCE(v_item ->> 'custom_note', '')), 120)
    );
  END LOOP;

  RETURN jsonb_build_object(
    'orderId', v_order_id,
    'orderNo', p_order_no,
    'subtotal', v_subtotal,
    'shippingFee', v_shipping_fee,
    'totalAmount', v_total_amount,
    'items', v_result_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_order_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
) TO service_role;
