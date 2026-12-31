import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase/admin";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rateLimit";
import { notifyAdminNewOrder } from "@/lib/notifications";
import { isPreviewModeActive } from "@/lib/preview";

interface IncomingOrderItem {
  productId: string;
  quantity: number;
  customNote?: string;
}

interface IncomingOrderBody {
  websiteTrap?: string;
  customerName?: string;
  customerPhone?: string;
  customerLineName?: string;
  customerEmail?: string;
  shippingMethod?: "711_myship" | "fami_good" | "post";
  paymentMethod?: "myship_cod" | "fami_cod" | "line_pay" | "jkopay" | "atm";
  shippingPostalCode?: string | null;
  shippingCity?: string | null;
  shippingDistrict?: string | null;
  shippingAddress?: string | null;
  invoiceType?: "two_part" | "three_part";
  invoiceTaxId?: string | null;
  invoiceTitle?: string | null;
  customerNote?: string;
  items?: IncomingOrderItem[];
}

interface AtomicOrderResult {
  orderId: string;
  orderNo: string;
  campaignId?: string | null;
  campaignName?: string | null;
  subtotal: number;
  shippingFee: number;
  totalAmount: number;
  items: Array<{
    title: string;
    unitPrice: number;
    quantity: number;
    customNote: string;
  }>;
}

const SHIPPING_LABELS: Record<"711_myship" | "fami_good" | "post", string> = {
  "711_myship": "7-11 賣貨便",
  fami_good: "全家好賣+",
  post: "郵寄包裹",
};

const VALID_PAYMENTS_BY_SHIPPING: Record<
  "711_myship" | "fami_good" | "post",
  ReadonlyArray<string>
> = {
  "711_myship": ["myship_cod"],
  fami_good: ["fami_cod"],
  post: ["line_pay", "jkopay", "atm"],
};

function normalizeTaiwanPhone(raw: string): string {
  const half = raw.normalize("NFKC").replace(/\D/g, "");
  if (half.startsWith("8869") && half.length === 12) {
    return `0${half.slice(3)}`;
  }
  return half;
}

function generateSecureOrderNo(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(5);
  let rand = "";
  for (let i = 0; i < 5; i++) {
    rand += alphabet[bytes[i] % alphabet.length];
  }
  return `AS${yy}${mm}${dd}-${rand}`;
}

function mapRpcError(message: string): { status: number; error: string } {
  if (message.startsWith("STORE_PAUSED:")) {
    return { status: 400, error: message.slice("STORE_PAUSED:".length) || "工作室目前暫停接單中。" };
  }
  if (message.startsWith("CAMPAIGN_CLOSED:")) {
    const campName = message.slice("CAMPAIGN_CLOSED:".length) || "目前檔期";
    return {
      status: 400,
      error: `「${campName}」已結單送印中，暫停繼續加單；如需詢問請聯繫官方 LINE@。`,
    };
  }
  if (message.startsWith("INSUFFICIENT_STOCK:")) {
    const [, title, stock] = message.split(":");
    return {
      status: 409,
      error: `「${title ?? "商品"}」目前僅剩 ${stock ?? 0} 件，請調整數量後再送出。`,
    };
  }
  if (message === "PRODUCT_UNAVAILABLE") {
    return { status: 400, error: "提籃中有商品已下架或售罄，請重新確認。" };
  }
  if (message.startsWith("PRODUCT_MAX_QTY:")) {
    const payload = message.slice("PRODUCT_MAX_QTY:".length);
    const sep = payload.lastIndexOf(":");
    const title = sep > 0 ? payload.slice(0, sep) : "此商品";
    const limit = sep > 0 ? payload.slice(sep + 1) : "1";
    return {
      status: 400,
      error: `「${title}」每筆訂單限購 ${limit} 個，如需多個請分開下單。`,
    };
  }
  if (message.startsWith("MAX_ITEM_QTY:")) {
    const cap = message.slice("MAX_ITEM_QTY:".length);
    return { status: 400, error: `單項商品單筆最多限購 ${cap} 件。` };
  }
  if (message.startsWith("MAX_TOTAL_QTY:")) {
    const cap = message.slice("MAX_TOTAL_QTY:".length);
    return { status: 400, error: `單筆訂單總件數上限為 ${cap} 件。` };
  }
  if (message.startsWith("CUSTOM_NOTE_REQUIRED:")) {
    const title = message.slice("CUSTOM_NOTE_REQUIRED:".length) || "此商品";
    return {
      status: 400,
      error: `「${title}」為客製化商品，請返回商品頁填寫客製內容後再送出。`,
    };
  }
  if (message === "EMPTY_ITEMS") {
    return { status: 400, error: "購物提籃是空的。" };
  }
  return { status: 500, error: "建立訂單失敗，請稍後再試。" };
}

export async function POST(request: Request) {
  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    return NextResponse.json(
      {
        ok: false,
        error: "伺服器尚未設定 SUPABASE_SERVICE_ROLE_KEY，請先補齊後重啟。",
      },
      { status: 503 }
    );
  }

  // 1. 分散式頻率限制防假單（同 IP 每 10 分鐘最多 5 筆）
  const ip = getClientIp(request);
  const allowed = await checkRateLimitDistributed(supabase, `order:${ip}`, 5, 600);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "送出過於頻繁，請稍候幾分鐘再試。" },
      { status: 429 }
    );
  }

  let body: IncomingOrderBody;
  try {
    body = (await request.json()) as IncomingOrderBody;
  } catch {
    return NextResponse.json({ ok: false, error: "無效的請求格式。" }, { status: 400 });
  }

  // 2. 防機器人蜜罐檢查
  if (body.websiteTrap && body.websiteTrap.trim().length > 0) {
    return NextResponse.json({ ok: false, error: "驗證失敗，請重新整理後再試。" }, { status: 400 });
  }

  // 3. 基本欄位與合法組合驗證
  const customerName = (body.customerName ?? "").trim();
  const customerPhone = normalizeTaiwanPhone(body.customerPhone ?? "");
  const customerLineName = (body.customerLineName ?? "").trim().slice(0, 50);
  const shippingMethod = body.shippingMethod;
  const paymentMethod = body.paymentMethod;
  const invoiceType = body.invoiceType ?? "two_part";
  const invoiceTaxId = (body.invoiceTaxId ?? "").normalize("NFKC").replace(/\D/g, "");
  const invoiceTitle = (body.invoiceTitle ?? "").trim().slice(0, 60);
  const incomingItems = Array.isArray(body.items) ? body.items : [];

  if (!customerName || customerName.length > 40) {
    return NextResponse.json({ ok: false, error: "請輸入正確的訂購人姓名。" }, { status: 400 });
  }
  if (customerPhone.length < 9 || customerPhone.length > 10) {
    return NextResponse.json({ ok: false, error: "請輸入正確的台灣手機號碼。" }, { status: 400 });
  }
  if (!customerLineName) {
    return NextResponse.json(
      { ok: false, error: "請填寫您的 LINE 顯示名稱，方便官方 LINE@ 找到您對單。" },
      { status: 400 }
    );
  }
  if (
    shippingMethod !== "711_myship" &&
    shippingMethod !== "fami_good" &&
    shippingMethod !== "post"
  ) {
    return NextResponse.json({ ok: false, error: "請選擇有效的取貨方式。" }, { status: 400 });
  }

  // 檢查商店目前開放的取貨方式（後台可隨時開關）
  const { data: shippingSetting } = await supabase
    .from("store_settings")
    .select("enabled_shipping_methods")
    .eq("id", 1)
    .maybeSingle();
  const enabledList = Array.isArray(shippingSetting?.enabled_shipping_methods)
    ? (shippingSetting.enabled_shipping_methods as string[])
    : null;
  if (enabledList && enabledList.length > 0 && !enabledList.includes(shippingMethod)) {
    return NextResponse.json(
      { ok: false, error: "本次開賣目前未開放此取貨方式，請重新整理頁面後選擇開放的取貨方式。" },
      { status: 400 }
    );
  }
  if (!paymentMethod || !VALID_PAYMENTS_BY_SHIPPING[shippingMethod].includes(paymentMethod)) {
    return NextResponse.json({ ok: false, error: "取貨與付款方式組合不正確。" }, { status: 400 });
  }
  if (shippingMethod === "post") {
    const addr = (body.shippingAddress ?? "").trim();
    const city = (body.shippingCity ?? "").trim();
    const dist = (body.shippingDistrict ?? "").trim();
    if (!city || !dist || !addr || addr.length > 120) {
      return NextResponse.json({ ok: false, error: "郵寄包裹請填寫完整收件地址。" }, { status: 400 });
    }
  }
  if (invoiceType === "three_part") {
    if (!/^\d{8}$/.test(invoiceTaxId) || !invoiceTitle) {
      return NextResponse.json(
        { ok: false, error: "三聯式手寫發票請填寫 8 碼統一編號與公司抬頭。" },
        { status: 400 }
      );
    }
  }
  if (incomingItems.length === 0) {
    return NextResponse.json({ ok: false, error: "購物提籃是空的。" }, { status: 400 });
  }

  const sanitizedItems = incomingItems.map((i) => ({
    product_id: String(i.productId ?? "").trim(),
    quantity: Math.floor(Number(i.quantity) || 0),
    custom_note: String(i.customNote ?? "").trim().slice(0, 500),
  }));

  if (sanitizedItems.some((i) => !i.product_id || i.quantity <= 0)) {
    return NextResponse.json({ ok: false, error: "商品項目或數量格式不正確。" }, { status: 400 });
  }

  // 4. 呼叫 PostgreSQL 單一原子交易 RPC（鎖列防超賣扣庫存＋寫入 orders ＋ order_items）
  const allowDraftPreview = await isPreviewModeActive();
  const orderNo = generateSecureOrderNo();
  const { data: rpcData, error: rpcErr } = await supabase.rpc("create_order_atomic", {
    p_order_no: orderNo,
    p_customer_name: customerName,
    p_customer_phone: customerPhone,
    p_customer_line_name: customerLineName,
    p_customer_email: (body.customerEmail ?? "").trim().slice(0, 100),
    p_shipping_method: shippingMethod,
    p_payment_method: paymentMethod,
    p_shipping_postal_code:
      shippingMethod === "post" ? (body.shippingPostalCode ?? "").trim().slice(0, 10) : null,
    p_shipping_city:
      shippingMethod === "post" ? (body.shippingCity ?? "").trim().slice(0, 20) : null,
    p_shipping_district:
      shippingMethod === "post" ? (body.shippingDistrict ?? "").trim().slice(0, 20) : null,
    p_shipping_address:
      shippingMethod === "post" ? (body.shippingAddress ?? "").trim().slice(0, 120) : null,
    p_invoice_type: invoiceType,
    p_invoice_tax_id: invoiceType === "three_part" ? invoiceTaxId : null,
    p_invoice_title: invoiceType === "three_part" ? invoiceTitle : null,
    p_customer_note: (body.customerNote ?? "").trim().slice(0, 200),
    p_items: sanitizedItems,
    p_allow_draft: allowDraftPreview,
  });

  if (rpcErr || !rpcData) {
    const mapped = mapRpcError(rpcErr?.message ?? "");
    return NextResponse.json({ ok: false, error: mapped.error }, { status: mapped.status });
  }

  const result = rpcData as AtomicOrderResult;

  // 5. 推播新單通知給阿棠（LINE 優先、滿額自動改 Resend 寄信；僅帶姓名／LINE 名稱／手機末三碼，絕不帶完整手機與地址）
  await notifyAdminNewOrder({
    orderNo: result.orderNo,
    campaignName: result.campaignName ?? null,
    customerName,
    customerLineName,
    phoneLast3: customerPhone.slice(-3),
    shippingLabel: SHIPPING_LABELS[shippingMethod],
    totalAmount: result.totalAmount,
    itemsSummary: result.items.map((i) => `${i.title} × ${i.quantity}`),
  });

  return NextResponse.json({
    ok: true,
    orderNo: result.orderNo,
    campaignId: result.campaignId ?? null,
    campaignName: result.campaignName ?? null,
    subtotal: result.subtotal,
    shippingFee: result.shippingFee,
    totalAmount: result.totalAmount,
    items: result.items,
  });
}
