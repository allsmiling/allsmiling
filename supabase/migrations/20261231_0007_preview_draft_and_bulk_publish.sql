-- ==============================================================================
-- 兜笑了 All Smiling — 內部預覽測試模式（允許測試員下單草稿）＋ 檔期草稿一鍵公開上架
-- Migration: 20261231_0007_preview_draft_and_bulk_publish.sql
-- ==============================================================================

-- 1. 升級原子化下單 RPC：新增 p_allow_draft（預設 FALSE，僅後端驗證通過內部預覽 Cookie 才可傳 TRUE）
DROP FUNCTION IF EXISTS public.create_order_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB
);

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
  p_items JSONB,
  p_allow_draft BOOLEAN DEFAULT FALSE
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
  v_campaign_id UUID := NULL;
  v_campaign_name TEXT := NULL;
  v_campaign_status TEXT := NULL;
BEGIN
  SELECT * INTO v_settings FROM public.store_settings WHERE id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'STORE_SETTINGS_MISSING'; END IF;
  IF v_settings.is_paused THEN
    RAISE EXCEPTION 'STORE_PAUSED:%', COALESCE(v_settings.pause_message, '工作室目前暫停接單中。');
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_ITEMS';
  END IF;

  SELECT COALESCE(SUM((elem ->> 'quantity')::INT), 0)::INT
  INTO v_total_qty
  FROM jsonb_array_elements(p_items) AS elem;

  IF v_total_qty <= 0 OR v_total_qty > v_settings.max_total_qty_per_order THEN
    RAISE EXCEPTION 'MAX_TOTAL_QTY:%', v_settings.max_total_qty_per_order;
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS tmp_order_prod_snap (
    product_id UUID PRIMARY KEY,
    title TEXT NOT NULL,
    price INT NOT NULL,
    orig_status TEXT NOT NULL,
    campaign_id UUID
  ) ON COMMIT DROP;
  TRUNCATE TABLE tmp_order_prod_snap;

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

    SELECT id, title, price, stock, status, campaign_id, max_qty_per_order
    INTO v_prod
    FROM public.products
    WHERE id = v_req.product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_UNAVAILABLE';
    END IF;

    IF p_allow_draft THEN
      IF v_prod.status NOT IN ('draft', 'in_stock', 'preorder') THEN
        RAISE EXCEPTION 'PRODUCT_UNAVAILABLE';
      END IF;
    ELSE
      IF v_prod.status NOT IN ('in_stock', 'preorder') THEN
        RAISE EXCEPTION 'PRODUCT_UNAVAILABLE';
      END IF;
    END IF;

    IF v_prod.max_qty_per_order IS NOT NULL AND v_need_qty > v_prod.max_qty_per_order THEN
      RAISE EXCEPTION 'PRODUCT_MAX_QTY:%:%', v_prod.title, v_prod.max_qty_per_order;
    END IF;

    IF v_prod.campaign_id IS NOT NULL THEN
      SELECT name, status INTO v_campaign_name, v_campaign_status
      FROM public.campaigns
      WHERE id = v_prod.campaign_id;

      IF v_campaign_status IS DISTINCT FROM 'open' THEN
        RAISE EXCEPTION 'CAMPAIGN_CLOSED:%', COALESCE(v_campaign_name, '目前檔期');
      END IF;

      IF v_campaign_id IS NULL THEN
        v_campaign_id := v_prod.campaign_id;
      END IF;
    END IF;

    IF v_prod.stock < v_need_qty THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK:%:%', v_prod.title, v_prod.stock;
    END IF;

    INSERT INTO tmp_order_prod_snap (product_id, title, price, orig_status, campaign_id)
    VALUES (v_prod.id, v_prod.title, v_prod.price, v_prod.status, v_prod.campaign_id);

    UPDATE public.products
    SET
      stock = stock - v_need_qty,
      status = CASE
        WHEN status = 'draft' THEN 'draft'
        WHEN (stock - v_need_qty) = 0 THEN 'sold_out'
        ELSE status
      END
    WHERE id = v_prod.id;
  END LOOP;

  SELECT COALESCE(SUM(s.price * (elem ->> 'quantity')::INT), 0)::INT
  INTO v_subtotal
  FROM jsonb_array_elements(p_items) AS elem
  JOIN tmp_order_prod_snap s ON s.product_id = (elem ->> 'product_id')::UUID;

  IF v_campaign_id IS NOT NULL THEN
    v_shipping_fee := 0;
  ELSIF v_subtotal >= v_settings.free_shipping_threshold THEN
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

  INSERT INTO public.orders (
    order_no, status, campaign_id, customer_name, customer_phone, customer_line_name, customer_email,
    shipping_method, shipping_postal_code, shipping_city, shipping_district, shipping_address,
    payment_method, invoice_type, invoice_tax_id, invoice_title,
    subtotal, shipping_fee, total_amount, customer_note, expires_at
  ) VALUES (
    p_order_no, 'pending_confirm', v_campaign_id, p_customer_name, p_customer_phone,
    COALESCE(p_customer_line_name, ''), COALESCE(p_customer_email, ''),
    p_shipping_method,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_postal_code ELSE NULL END,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_city ELSE NULL END,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_district ELSE NULL END,
    CASE WHEN p_shipping_method = 'post' THEN p_shipping_address ELSE NULL END,
    p_payment_method, p_invoice_type,
    CASE WHEN p_invoice_type = 'three_part' THEN p_invoice_tax_id ELSE NULL END,
    CASE WHEN p_invoice_type = 'three_part' THEN p_invoice_title ELSE NULL END,
    v_subtotal, v_shipping_fee, v_total_amount, COALESCE(p_customer_note, ''), v_expires_at
  ) RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT product_id AS id, title, price, orig_status AS status
    INTO v_prod
    FROM tmp_order_prod_snap
    WHERE product_id = (v_item ->> 'product_id')::UUID;

    INSERT INTO public.order_items (
      order_id, product_id, product_title, product_status_snapshot, unit_price, quantity, custom_note
    ) VALUES (
      v_order_id,
      v_prod.id,
      v_prod.title,
      CASE WHEN v_prod.status IN ('preorder', 'draft') THEN 'preorder' ELSE 'in_stock' END,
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
    'campaignId', v_campaign_id,
    'campaignName', v_campaign_name,
    'subtotal', v_subtotal,
    'shippingFee', v_shipping_fee,
    'totalAmount', v_total_amount,
    'items', v_result_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, BOOLEAN
) TO service_role;

-- 2. 檔期草稿一鍵公開上架 RPC（限管理員白名單）
CREATE OR REPLACE FUNCTION public.publish_campaign_drafts(
  p_campaign_id UUID,
  p_target_status TEXT DEFAULT 'preorder'
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT := 0;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin access required';
  END IF;

  IF p_target_status NOT IN ('in_stock', 'preorder') THEN
    RAISE EXCEPTION 'Invalid target status: %', p_target_status;
  END IF;

  UPDATE public.products
  SET status = p_target_status
  WHERE campaign_id = p_campaign_id
    AND status = 'draft';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_campaign_drafts(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.publish_campaign_drafts(UUID, TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
