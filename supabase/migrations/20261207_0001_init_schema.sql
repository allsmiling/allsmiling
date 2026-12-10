-- ==============================================================================
-- 兜笑了 All Smiling — Supabase 初始資料庫架構、RLS 權限隔離與 Storage 規則
-- Migration: 20261207_0001_init_schema.sql
--
-- 資安重點檢核：
-- 1. 全表強制啟用 Row Level Security (RLS)。
-- 2. 管理員權限採用獨立白名單表 (public.admin_users) + public.is_admin()，
--    不單靠 auth.role() = 'authenticated'（並搭配 Supabase 關閉公開註冊）。
-- 3. orders / order_items 禁止公開匿名讀寫，防止透過公開金鑰撈取顧客個資。
-- 4. 超商取貨 (711_myship / fami_good) 透過 CHECK 約束禁止寫入住家地址（個資最小化）。
-- 5. Storage product-images 設為公開只讀、僅管理員白名單可寫入／刪除。
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. 共用工具函式：自動更新 updated_at
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 1. 管理員白名單表 (admin_users) 與權限檢查函式 (is_admin)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  email TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '工作室管理員',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT admin_users_email_lowercase CHECK (email = lower(email))
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- admin_users 不開放任何前台 anon / authenticated 直接讀寫，
-- 僅透過 Supabase SQL Editor 或 Service Role 管理白名單。

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, anon;

-- ------------------------------------------------------------------------------
-- 2. 商店全域設定表 (store_settings) — 單列設定（含暫停接單開關、運費與防假單上限）
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.store_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  pause_message TEXT NOT NULL DEFAULT '工作室目前暫停接單中，預計近期重新開放，歡迎先至官方 LINE@ 洽詢。',
  announcement TEXT NOT NULL DEFAULT '',
  hold_hours INT NOT NULL DEFAULT 48 CHECK (hold_hours BETWEEN 1 AND 168),
  max_qty_per_item INT NOT NULL DEFAULT 20 CHECK (max_qty_per_item BETWEEN 1 AND 200),
  max_total_qty_per_order INT NOT NULL DEFAULT 60 CHECK (max_total_qty_per_order BETWEEN 1 AND 500),
  shipping_fee_711 INT NOT NULL DEFAULT 38 CHECK (shipping_fee_711 >= 0),
  shipping_fee_fami INT NOT NULL DEFAULT 39 CHECK (shipping_fee_fami >= 0),
  shipping_fee_post INT NOT NULL DEFAULT 80 CHECK (shipping_fee_post >= 0),
  free_shipping_threshold INT NOT NULL DEFAULT 1500 CHECK (free_shipping_threshold >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.store_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TRIGGER trg_store_settings_updated_at
  BEFORE UPDATE ON public.store_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public can read store settings"
  ON public.store_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Admins can update store settings"
  ON public.store_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- 3. 商品資料表 (products) — 支援完整生命週期：草稿/預購/現貨/售罄/作品集/下架
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('cny', 'fabric', 'goods')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'preorder', 'in_stock', 'sold_out', 'archive', 'hidden')),
  price INT NOT NULL CHECK (price >= 0),
  stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 0,
  images TEXT[] NOT NULL DEFAULT '{}',
  description TEXT NOT NULL DEFAULT '',
  care_note TEXT NOT NULL DEFAULT '',
  preorder_close_at TIMESTAMPTZ,
  estimated_ship_window TEXT NOT NULL DEFAULT '',
  allow_custom_note BOOLEAN NOT NULL DEFAULT FALSE,
  season_tag TEXT NOT NULL DEFAULT '',
  wish_count INT NOT NULL DEFAULT 0 CHECK (wish_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_status_category
  ON public.products (status, category, sort_order);

CREATE INDEX IF NOT EXISTS idx_products_season_tag
  ON public.products (season_tag)
  WHERE season_tag <> '';

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- 前台僅能讀取公開狀態（隱藏草稿 draft 與下架 hidden）
CREATE POLICY "Public can read visible products"
  ON public.products
  FOR SELECT
  TO anon, authenticated
  USING (status IN ('preorder', 'in_stock', 'sold_out', 'archive'));

-- 管理員可完整檢視與管理所有狀態商品
CREATE POLICY "Admins can read all products"
  ON public.products
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can insert products"
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update products"
  ON public.products
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete products"
  ON public.products
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 4. 訂單主表 (orders) — 嚴格 RLS 隔離、超商免地址約束、手寫二/三聯發票、併單/拆單
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_confirm'
    CHECK (status IN (
      'pending_confirm', -- 待 LINE@ 回報確認（48h 內保留庫存）
      'confirmed',       -- 已對單／待製作
      'in_production',   -- 製作／繪製中
      'shipped',         -- 已出貨（附寄件編號）
      'completed',       -- 已完成
      'cancelled',       -- 已取消（庫存已回補）
      'expired'          -- 逾 48h 未回報自動釋放（庫存已回補）
    )),

  -- 顧客聯絡資訊（嚴格僅限管理員與後端 API 存取）
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_line_name TEXT NOT NULL DEFAULT '',
  customer_email TEXT NOT NULL DEFAULT '',

  -- 物流與付款（超商取貨不收集住家地址）
  shipping_method TEXT NOT NULL CHECK (shipping_method IN ('711_myship', 'fami_good', 'post')),
  shipping_postal_code TEXT,
  shipping_city TEXT,
  shipping_district TEXT,
  shipping_address TEXT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('myship_cod', 'fami_cod', 'line_pay', 'jkopay', 'atm')),

  -- 手寫發票（阿棠已確認具統編，可隨貨附手寫二聯／三聯發票）
  invoice_type TEXT NOT NULL DEFAULT 'two_part' CHECK (invoice_type IN ('two_part', 'three_part')),
  invoice_tax_id TEXT,
  invoice_title TEXT,

  -- 金額明細
  subtotal INT NOT NULL CHECK (subtotal >= 0),
  shipping_fee INT NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  total_amount INT NOT NULL CHECK (total_amount >= 0),

  -- 備註、物流單號與併單／拆單關聯
  customer_note TEXT NOT NULL DEFAULT '',
  admin_note TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  merged_into_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  split_from_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,

  -- 庫存保留期限與個資保存治理
  expires_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  pii_anonymized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- 個資最小化約束：超商取貨時地址欄位必須為 NULL
  CONSTRAINT orders_convenience_store_no_address CHECK (
    shipping_method = 'post' OR (
      shipping_postal_code IS NULL
      AND shipping_city IS NULL
      AND shipping_district IS NULL
      AND shipping_address IS NULL
    )
  ),
  -- 二聯式發票不存統編與抬頭
  CONSTRAINT orders_two_part_no_tax_id CHECK (
    invoice_type = 'three_part' OR (
      invoice_tax_id IS NULL AND invoice_title IS NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_orders_order_no_phone
  ON public.orders (order_no, customer_phone);

CREATE INDEX IF NOT EXISTS idx_orders_status_created
  ON public.orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_expires_at
  ON public.orders (expires_at)
  WHERE status = 'pending_confirm';

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- 前台匿名完全禁止讀寫 orders（下單與雙重核對查單一律透過 Next.js 後端 API 執行）
CREATE POLICY "Admins can manage orders"
  ON public.orders
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- 5. 訂單明細表 (order_items)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_title TEXT NOT NULL,
  product_status_snapshot TEXT NOT NULL CHECK (product_status_snapshot IN ('in_stock', 'preorder')),
  unit_price INT NOT NULL CHECK (unit_price >= 0),
  quantity INT NOT NULL CHECK (quantity > 0),
  custom_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage order items"
  ON public.order_items
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- 6. 原子化庫存回補與 48 小時逾期釋放函式（僅限管理員或伺服器端 Service Role 呼叫）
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

  -- 若由 authenticated 呼叫，必須通過管理員白名單檢查
  IF auth.role() = 'authenticated' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin access required';
  END IF;

  SELECT status INTO v_current_status
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF v_current_status IS NULL THEN
    RETURN FALSE;
  END IF;

  -- 已取消或已過期則不重複回補庫存
  IF v_current_status IN ('cancelled', 'expired') THEN
    RETURN FALSE;
  END IF;

  UPDATE public.products p
  SET
    stock = p.stock + oi.qty_sum,
    status = CASE
      WHEN p.status = 'sold_out' AND (p.stock + oi.qty_sum) > 0 THEN 'in_stock'
      ELSE p.status
    END
  FROM (
    SELECT product_id, SUM(quantity)::INT AS qty_sum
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

CREATE OR REPLACE FUNCTION public.release_expired_orders()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_count INT := 0;
BEGIN
  FOR v_rec IN
    SELECT id
    FROM public.orders
    WHERE status = 'pending_confirm'
      AND expires_at IS NOT NULL
      AND expires_at < NOW()
  LOOP
    IF public.cancel_order_and_restore_stock(v_rec.id, 'expired') THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.release_expired_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_expired_orders() TO service_role;

-- ------------------------------------------------------------------------------
-- 7. Storage Bucket: product-images（公開只讀、僅管理員可上傳／修改／刪除）
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  TRUE,
  5242880, -- 單檔上限 5MB（手機後台上傳前會先壓縮成 WebP 並移除 EXIF GPS）
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "Public can view product images"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'product-images');

CREATE POLICY "Admins can upload product images"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.is_admin());

CREATE POLICY "Admins can update product images"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin())
  WITH CHECK (bucket_id = 'product-images' AND public.is_admin());

CREATE POLICY "Admins can delete product images"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin());

-- ------------------------------------------------------------------------------
-- 8. 明確授予角色基礎表權限（仍全程受上述 RLS + is_admin() 白名單嚴格把關）
-- ------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- 商店設定：公開只讀、認證管理員可改（由 RLS is_admin() 把關）
GRANT SELECT ON TABLE public.store_settings TO anon, authenticated;
GRANT UPDATE ON TABLE public.store_settings TO authenticated;

-- 商品表：公開只讀（由 RLS 過濾草稿與下架）、認證管理員可增刪改（由 RLS is_admin() 把關）
GRANT SELECT ON TABLE public.products TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.products TO authenticated;

-- 訂單與明細：anon 完全無權限；authenticated 僅管理員白名單可讀寫（由 RLS is_admin() 把關）
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_items TO authenticated;

