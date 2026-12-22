-- ==============================================================================
-- 兜笑了 All Smiling — 後台可隨時開關取貨方式（本次首賣先僅開 7-11 賣貨便）
-- Migration: 20261222_0006_enabled_shipping_methods.sql
-- ==============================================================================

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS enabled_shipping_methods TEXT[] NOT NULL
    DEFAULT ARRAY['711_myship', 'fami_good', 'post'];

-- 本次地墊首賣先僅開放 7-11 賣貨便（之後隨時可在 /admin 商店設定一鍵勾回全家與郵寄）
UPDATE public.store_settings
SET enabled_shipping_methods = ARRAY['711_myship']
WHERE id = 1;

NOTIFY pgrst, 'reload schema';
