import { NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase/admin";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rateLimit";

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_confirm: "待 LINE@ 回報確認（保留庫存 48 小時）",
  confirmed: "已對單確認・排程準備中",
  in_production: "工作室製作／繪製中",
  shipped: "已出貨",
  completed: "已完成",
  cancelled: "已取消",
  expired: "逾期未回報（已釋放庫存）",
};

const SHIPPING_LABELS: Record<string, string> = {
  "711_myship": "7-11 賣貨便",
  fami_good: "全家好賣+",
  post: "郵寄包裹",
};

function maskName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= 1) return "＊";
  if (trimmed.length === 2) return `${trimmed[0]}＊`;
  return `${trimmed[0]}${"＊".repeat(trimmed.length - 2)}${trimmed[trimmed.length - 1]}`;
}

function normalizeTaiwanPhone(raw: string): string {
  const half = raw.normalize("NFKC").replace(/\D/g, "");
  if (half.startsWith("8869") && half.length === 12) {
    return `0${half.slice(3)}`;
  }
  return half;
}

export async function POST(request: Request) {
  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "查單服務尚未完成環境變數設定。" },
      { status: 503 }
    );
  }

  // 分散式速率限制防暴力猜單號（同 IP 每 5 分鐘最多 10 次）
  const ip = getClientIp(request);
  const allowed = await checkRateLimitDistributed(supabase, `track:${ip}`, 10, 300);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "查詢次數過多，請稍候幾分鐘再試。" },
      { status: 429 }
    );
  }

  let body: { orderNo?: string; phone?: string };
  try {
    body = (await request.json()) as { orderNo?: string; phone?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "無效的請求格式。" }, { status: 400 });
  }

  const orderNo = (body.orderNo ?? "").normalize("NFKC").replace(/\s+/g, "").toUpperCase();
  const phone = normalizeTaiwanPhone(body.phone ?? "");

  if (!orderNo || phone.length < 9) {
    return NextResponse.json(
      { ok: false, error: "請同時輸入「訂單編號」與「下單手機號碼」進行雙重核對。" },
      { status: 400 }
    );
  }

  const { data: order, error } = await supabase
    .from("orders")
    .select(
      "id, order_no, status, campaign_id, customer_name, shipping_method, total_amount, tracking_number, created_at"
    )
    .eq("order_no", orderNo)
    .eq("customer_phone", phone)
    .maybeSingle();

  if (error || !order) {
    return NextResponse.json(
      { ok: false, error: "查無符合的訂單，請確認訂單編號與下單手機號碼是否正確。" },
      { status: 404 }
    );
  }

  const { data: items } = await supabase
    .from("order_items")
    .select("product_title, quantity, unit_price, custom_note")
    .eq("order_id", order.id);

  // 若為檔期累單，同步彙整同一支手機在本檔期累計的所有有效加單（已完成雙重核對，不外露他人個資）
  let campaignBatch: {
    campaignName: string;
    campaignStatus: string;
    orderCount: number;
    allOrderNos: string[];
    combinedSubtotal: number;
    freeShippingThreshold: number;
    combinedItems: Array<{ title: string; quantity: number; unitPrice: number }>;
  } | null = null;

  if (order.campaign_id) {
    const [campRes, batchOrdersRes, settingsRes] = await Promise.all([
      supabase
        .from("campaigns")
        .select("name, status")
        .eq("id", order.campaign_id)
        .maybeSingle(),
      supabase
        .from("orders")
        .select("id, order_no, subtotal, order_items(product_title, quantity, unit_price)")
        .eq("campaign_id", order.campaign_id)
        .eq("customer_phone", phone)
        .not("status", "in", "(cancelled,expired)")
        .order("created_at", { ascending: true }),
      supabase
        .from("store_settings")
        .select("free_shipping_threshold")
        .eq("id", 1)
        .maybeSingle(),
    ]);

    const batchOrders = (batchOrdersRes.data ?? []) as Array<{
      id: string;
      order_no: string;
      subtotal: number;
      order_items?: Array<{ product_title: string; quantity: number; unit_price: number }>;
    }>;

    if (campRes.data && batchOrders.length > 0) {
      const mergedItemMap = new Map<string, { title: string; quantity: number; unitPrice: number }>();
      let combinedSubtotal = 0;

      for (const bo of batchOrders) {
        combinedSubtotal += bo.subtotal ?? 0;
        for (const it of bo.order_items ?? []) {
          const key = `${it.product_title}__${it.unit_price}`;
          const prev = mergedItemMap.get(key) ?? {
            title: it.product_title,
            quantity: 0,
            unitPrice: it.unit_price,
          };
          prev.quantity += it.quantity;
          mergedItemMap.set(key, prev);
        }
      }

      campaignBatch = {
        campaignName: campRes.data.name,
        campaignStatus: campRes.data.status,
        orderCount: batchOrders.length,
        allOrderNos: batchOrders.map((b) => b.order_no),
        combinedSubtotal,
        freeShippingThreshold: settingsRes.data?.free_shipping_threshold ?? 1500,
        combinedItems: Array.from(mergedItemMap.values()),
      };
    }
  }

  // 嚴格遮罩：僅回傳遮罩姓名、狀態、物流單號與品項，絕不回傳手機、地址、Email、統編
  return NextResponse.json({
    ok: true,
    order: {
      orderNo: order.order_no,
      maskedName: maskName(order.customer_name),
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status] ?? order.status,
      shippingLabel: SHIPPING_LABELS[order.shipping_method] ?? order.shipping_method,
      totalAmount: order.total_amount,
      trackingNumber: order.tracking_number || "",
      createdAt: order.created_at,
      items: items ?? [],
      campaignBatch,
    },
  });
}
