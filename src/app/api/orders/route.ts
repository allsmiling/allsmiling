import { NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase/admin";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { notifyAdminNewOrder } from "@/lib/notifications";
import type { ProductRow, StoreSettingsRow } from "@/types/shop";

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

const SHIPPING_LABELS: Record<"711_myship" | "fami_good" | "post", string> = {
  "711_myship": "7-11 賣貨便",
  fami_good: "全家好賣+",
  post: "郵寄包裹",
};

function generateOrderNo(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `AS${yy}${mm}${dd}-${rand}`;
}

export async function POST(request: Request) {
  // 1. 頻率限制防假單（同 IP 每 10 分鐘最多 5 筆）
  const ip = getClientIp(request);
  if (!checkRateLimit(`order:${ip}`, 5, 10 * 60 * 1000)) {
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

  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    return NextResponse.json(
      {
        ok: false,
        error: "伺服器尚未設定 SUPABASE_SERVICE_ROLE_KEY，請先於 .env.local 補齊後重啟。",
      },
      { status: 503 }
    );
  }

  // 3. 基本欄位驗證
  const customerName = (body.customerName ?? "").trim();
  const customerPhone = (body.customerPhone ?? "").replace(/\D/g, "");
  const shippingMethod = body.shippingMethod;
  const paymentMethod = body.paymentMethod;
  const invoiceType = body.invoiceType ?? "two_part";
  const incomingItems = Array.isArray(body.items) ? body.items : [];

  if (!customerName || customerName.length > 40) {
    return NextResponse.json({ ok: false, error: "請輸入正確的訂購人姓名。" }, { status: 400 });
  }
  if (customerPhone.length < 9 || customerPhone.length > 10) {
    return NextResponse.json({ ok: false, error: "請輸入正確的台灣手機號碼。" }, { status: 400 });
  }
  if (
    shippingMethod !== "711_myship" &&
    shippingMethod !== "fami_good" &&
    shippingMethod !== "post"
  ) {
    return NextResponse.json({ ok: false, error: "請選擇有效的取貨方式。" }, { status: 400 });
  }
  if (
    paymentMethod !== "myship_cod" &&
    paymentMethod !== "fami_cod" &&
    paymentMethod !== "line_pay" &&
    paymentMethod !== "jkopay" &&
    paymentMethod !== "atm"
  ) {
    return NextResponse.json({ ok: false, error: "請選擇有效的付款方式。" }, { status: 400 });
  }
  if (shippingMethod === "post" && !(body.shippingAddress ?? "").trim()) {
    return NextResponse.json({ ok: false, error: "郵寄包裹請填寫完整收件地址。" }, { status: 400 });
  }
  if (invoiceType === "three_part") {
    if (!/^\d{8}$/.test((body.invoiceTaxId ?? "").trim()) || !(body.invoiceTitle ?? "").trim()) {
      return NextResponse.json(
        { ok: false, error: "三聯式手寫發票請填寫 8 碼統一編號與公司抬頭。" },
        { status: 400 }
      );
    }
  }
  if (incomingItems.length === 0) {
    return NextResponse.json({ ok: false, error: "購物提籃是空的。" }, { status: 400 });
  }

  // 4. 讀取商店全域設定（暫停接單、單筆上限、運費）
  const { data: settingsData } = await supabase
    .from("store_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  const settings = settingsData as StoreSettingsRow | null;
  if (settings?.is_paused) {
    return NextResponse.json(
      { ok: false, error: settings.pause_message || "工作室目前暫停接單中。" },
      { status: 400 }
    );
  }

  const maxQtyPerItem = settings?.max_qty_per_item ?? 20;
  const maxTotalQty = settings?.max_total_qty_per_order ?? 60;
  const holdHours = settings?.hold_hours ?? 48;

  const totalQty = incomingItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
  if (totalQty <= 0 || totalQty > maxTotalQty) {
    return NextResponse.json(
      { ok: false, error: `單筆訂單總件數須介於 1 至 ${maxTotalQty} 件之間。` },
      { status: 400 }
    );
  }

  // 5. 從資料庫讀取真實商品價格與庫存（絕不信任前端傳來的價格）
  const productIds = Array.from(new Set(incomingItems.map((i) => i.productId)));
  const { data: productRows, error: prodErr } = await supabase
    .from("products")
    .select("*")
    .in("id", productIds);

  if (prodErr || !productRows) {
    return NextResponse.json({ ok: false, error: "無法驗證商品庫存，請稍後再試。" }, { status: 500 });
  }

  const productMap = new Map<string, ProductRow>();
  for (const row of productRows as ProductRow[]) {
    productMap.set(row.id, row);
  }

  // 依 productId 加總欲購買數量檢查上限與庫存
  const qtyByProduct = new Map<string, number>();
  for (const item of incomingItems) {
    const qty = Math.floor(Number(item.quantity) || 0);
    if (qty <= 0 || qty > maxQtyPerItem) {
      return NextResponse.json(
        { ok: false, error: `單項商品數量須介於 1 至 ${maxQtyPerItem} 件之間。` },
        { status: 400 }
      );
    }
    qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + qty);
  }

  for (const [pid, needQty] of qtyByProduct.entries()) {
    const p = productMap.get(pid);
    if (!p || (p.status !== "in_stock" && p.status !== "preorder")) {
      return NextResponse.json(
        { ok: false, error: "提籃中有商品已下架或無法購買，請重新確認。" },
        { status: 400 }
      );
    }
    if (needQty > maxQtyPerItem) {
      return NextResponse.json(
        { ok: false, error: `「${p.title}」單筆最多限購 ${maxQtyPerItem} 件。` },
        { status: 400 }
      );
    }
    if (p.stock < needQty) {
      return NextResponse.json(
        { ok: false, error: `「${p.title}」目前僅剩 ${p.stock} 件，請調整數量。` },
        { status: 409 }
      );
    }
  }

  // 6. 樂觀鎖扣減庫存（防超賣；若中途失敗則回補已扣減項目）
  const deducted: Array<{ productId: string; qty: number; prevStatus: ProductRow["status"] }> = [];
  for (const [pid, needQty] of qtyByProduct.entries()) {
    const p = productMap.get(pid)!;
    const nextStock = p.stock - needQty;
    const nextStatus = nextStock === 0 ? "sold_out" : p.status;

    const { data: updatedRow, error: updErr } = await supabase
      .from("products")
      .update({ stock: nextStock, status: nextStatus })
      .eq("id", pid)
      .gte("stock", needQty)
      .select("id")
      .maybeSingle();

    if (updErr || !updatedRow) {
      // 回補先前已扣減的庫存
      for (const prev of deducted) {
        const prevProd = productMap.get(prev.productId)!;
        await supabase
          .from("products")
          .update({ stock: prevProd.stock, status: prev.prevStatus })
          .eq("id", prev.productId);
      }
      return NextResponse.json(
        { ok: false, error: `「${p.title}」庫存剛剛異動，請重新確認後再送出。` },
        { status: 409 }
      );
    }
    deducted.push({ productId: pid, qty: needQty, prevStatus: p.status });
  }

  // 7. 計算金額並寫入 orders 與 order_items
  let subtotal = 0;
  const orderItemsPayload = incomingItems.map((item) => {
    const p = productMap.get(item.productId)!;
    const qty = Math.floor(Number(item.quantity));
    subtotal += p.price * qty;
    return {
      product_id: p.id,
      product_title: p.title,
      product_status_snapshot: p.status === "preorder" ? "preorder" : "in_stock",
      unit_price: p.price,
      quantity: qty,
      custom_note: (item.customNote ?? "").trim().slice(0, 120),
    };
  });

  const freeThreshold = settings?.free_shipping_threshold ?? 1500;
  const rawShipFee =
    shippingMethod === "711_myship"
      ? (settings?.shipping_fee_711 ?? 38)
      : shippingMethod === "fami_good"
        ? (settings?.shipping_fee_fami ?? 39)
        : (settings?.shipping_fee_post ?? 80);
  const shippingFee = subtotal >= freeThreshold ? 0 : rawShipFee;
  const totalAmount = subtotal + shippingFee;

  const orderNo = generateOrderNo();
  const expiresAt = new Date(Date.now() + holdHours * 60 * 60 * 1000).toISOString();

  const { data: orderRow, error: orderErr } = await supabase
    .from("orders")
    .insert({
      order_no: orderNo,
      status: "pending_confirm",
      customer_name: customerName,
      customer_phone: customerPhone,
      customer_line_name: (body.customerLineName ?? "").trim().slice(0, 50),
      customer_email: (body.customerEmail ?? "").trim().slice(0, 100),
      shipping_method: shippingMethod,
      shipping_postal_code: shippingMethod === "post" ? (body.shippingPostalCode ?? null) : null,
      shipping_city: shippingMethod === "post" ? (body.shippingCity ?? null) : null,
      shipping_district: shippingMethod === "post" ? (body.shippingDistrict ?? null) : null,
      shipping_address: shippingMethod === "post" ? (body.shippingAddress ?? "").trim() : null,
      payment_method: paymentMethod,
      invoice_type: invoiceType,
      invoice_tax_id: invoiceType === "three_part" ? (body.invoiceTaxId ?? "").trim() : null,
      invoice_title: invoiceType === "three_part" ? (body.invoiceTitle ?? "").trim() : null,
      subtotal,
      shipping_fee: shippingFee,
      total_amount: totalAmount,
      customer_note: (body.customerNote ?? "").trim().slice(0, 200),
      expires_at: expiresAt,
    })
    .select("id, order_no")
    .single();

  if (orderErr || !orderRow) {
    // 訂單寫入失敗時回補庫存
    for (const prev of deducted) {
      const prevProd = productMap.get(prev.productId)!;
      await supabase
        .from("products")
        .update({ stock: prevProd.stock, status: prev.prevStatus })
        .eq("id", prev.productId);
    }
    return NextResponse.json({ ok: false, error: "建立訂單失敗，請稍後再試。" }, { status: 500 });
  }

  await supabase.from("order_items").insert(
    orderItemsPayload.map((item) => ({
      ...item,
      order_id: orderRow.id,
    }))
  );

  // 8. 推播新單通知給阿棠（LINE 優先、滿額自動改 Resend 寄信；僅帶姓名／LINE 名稱／手機末三碼，絕不帶完整手機與地址）
  await notifyAdminNewOrder({
    orderNo: orderRow.order_no,
    customerName,
    customerLineName: (body.customerLineName ?? "").trim().slice(0, 50),
    phoneLast3: customerPhone.slice(-3),
    shippingLabel: SHIPPING_LABELS[shippingMethod],
    totalAmount,
    itemsSummary: orderItemsPayload.map((i) => `${i.product_title} × ${i.quantity}`),
  });

  return NextResponse.json({
    ok: true,
    orderNo: orderRow.order_no,
    totalAmount,
  });
}
