-- ==============================================================================
-- 兜笑了 All Smiling — 擴充彈性分類、商品自訂標籤 (tags)
-- Migration: 20261210_0002_dynamic_categories_and_tags.sql
-- ==============================================================================

-- 1. 解除 products.category 只能填 3 種固定英文代碼的限制，改為阿棠可自由新增分類
ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_category_check;

-- 2. 新增商品自訂標籤陣列欄位 (tags)，例如：['彌月禮', '限量現貨', '小紙箱']
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_products_tags
  ON public.products USING GIN (tags);

-- 3. 在 store_settings 加入阿棠可自訂的商品分類清單
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS custom_categories TEXT[] NOT NULL DEFAULT ARRAY[
    '春聯・紅包',
    '圍兜・手帕',
    '平安符袋・布藝',
    '胸章・吊飾',
    '3D列印・小物',
    '客製手繪'
  ];

-- 確保既有單列設定補上預設分類
UPDATE public.store_settings
SET custom_categories = ARRAY[
  '春聯・紅包',
  '圍兜・手帕',
  '平安符袋・布藝',
  '胸章・吊飾',
  '3D列印・小物',
  '客製手繪'
]
WHERE id = 1 AND (custom_categories IS NULL OR array_length(custom_categories, 1) IS NULL);
