export type ProductCategory = "cny" | "fabric" | "goods";

export type ProductStatus =
  | "draft"
  | "preorder"
  | "in_stock"
  | "sold_out"
  | "archive"
  | "hidden";

export interface ProductRow {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: ProductCategory;
  status: ProductStatus;
  price: number;
  stock: number;
  is_featured: boolean;
  sort_order: number;
  images: string[];
  description: string;
  care_note: string;
  preorder_close_at: string | null;
  estimated_ship_window: string;
  allow_custom_note: boolean;
  season_tag: string;
  wish_count: number;
  created_at: string;
  updated_at: string;
}

export interface StoreSettingsRow {
  id: number;
  is_paused: boolean;
  pause_message: string;
  announcement: string;
  hold_hours: number;
  max_qty_per_item: number;
  max_total_qty_per_order: number;
  shipping_fee_711: number;
  shipping_fee_fami: number;
  shipping_fee_post: number;
  free_shipping_threshold: number;
  updated_at: string;
}

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  cny: "2027 春聯・紅包",
  fabric: "手作布藝",
  goods: "文創小物",
};

export const STATUS_LABELS: Record<ProductStatus, string> = {
  draft: "草稿",
  preorder: "預購中",
  in_stock: "現貨",
  sold_out: "售罄",
  archive: "作品集",
  hidden: "已下架",
};
