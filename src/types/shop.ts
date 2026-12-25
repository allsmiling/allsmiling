export type ProductCategory = string;

export type ProductStatus =
  | "draft"
  | "preorder"
  | "in_stock"
  | "sold_out"
  | "archive"
  | "hidden";

export type CampaignStatus = "open" | "printing" | "settling" | "closed";

export interface CampaignRow {
  id: string;
  name: string;
  status: CampaignStatus;
  notice: string;
  cutoff_note: string;
  ship_note: string;
  created_at: string;
  updated_at: string;
}

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  open: "開放持續加單中",
  printing: "已截單・送印製作中",
  settling: "已到貨・統一結單出貨",
  closed: "已結案",
};

export interface ProductRow {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: ProductCategory;
  tags?: string[];
  campaign_id?: string | null;
  status: ProductStatus;
  price: number;
  original_price?: number | null;
  max_qty_per_order?: number | null;
  stock: number;
  is_featured: boolean;
  sort_order: number;
  images: string[];
  description: string;
  care_note: string;
  preorder_close_at: string | null;
  estimated_ship_window: string;
  allow_custom_note: boolean;
  custom_note_label?: string;
  custom_note_placeholder?: string;
  custom_note_required?: boolean;
  custom_note_per_item?: boolean;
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
  custom_categories?: string[];
  enabled_shipping_methods?: ShippingMethod[];
  updated_at: string;
}

export const DEFAULT_CATEGORIES: string[] = [
  "春聯・紅包",
  "圍兜・手帕",
  "平安符袋・布藝",
  "胸章・吊飾",
  "3D列印・小物",
  "客製手繪",
];

export const CATEGORY_LABELS: Record<string, string> = {
  cny: "春聯・紅包",
  fabric: "手作布藝",
  goods: "文創小物",
};

export function getCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

export const STATUS_LABELS: Record<ProductStatus, string> = {
  draft: "草稿",
  preorder: "預購中",
  in_stock: "現貨",
  sold_out: "售罄",
  archive: "作品集",
  hidden: "已下架",
};

export type OrderStatus =
  | "pending_confirm"
  | "confirmed"
  | "in_production"
  | "shipped"
  | "completed"
  | "cancelled"
  | "expired";

export type ShippingMethod = "711_myship" | "fami_good" | "post";
export type PaymentMethod = "myship_cod" | "fami_cod" | "line_pay" | "jkopay" | "atm";

export interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: string | null;
  product_title: string;
  product_status_snapshot: "in_stock" | "preorder";
  unit_price: number;
  quantity: number;
  custom_note: string;
  created_at: string;
}

export interface OrderRow {
  id: string;
  order_no: string;
  status: OrderStatus;
  campaign_id?: string | null;
  customer_name: string;
  customer_phone: string;
  customer_line_name: string;
  customer_email: string;
  shipping_method: ShippingMethod;
  shipping_postal_code: string | null;
  shipping_city: string | null;
  shipping_district: string | null;
  shipping_address: string | null;
  payment_method: PaymentMethod;
  invoice_type: "two_part" | "three_part";
  invoice_tax_id: string | null;
  invoice_title: string | null;
  subtotal: number;
  shipping_fee: number;
  total_amount: number;
  customer_note: string;
  admin_note: string;
  tracking_number: string;
  merged_into_order_id: string | null;
  split_from_order_id: string | null;
  expires_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  order_items?: OrderItemRow[];
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_confirm: "待 LINE@ 確認",
  confirmed: "已對單待製作",
  in_production: "製作／繪製中",
  shipped: "已出貨",
  completed: "已完成",
  cancelled: "已取消",
  expired: "逾期釋放",
};

export const SHIPPING_METHOD_LABELS: Record<ShippingMethod, string> = {
  "711_myship": "7-11 賣貨便",
  fami_good: "全家好賣+",
  post: "郵寄包裹",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  myship_cod: "賣貨便取貨付款",
  fami_cod: "好賣+取貨付款",
  line_pay: "LINE Pay",
  jkopay: "街口支付",
  atm: "ATM 轉帳",
};
