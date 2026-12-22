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

interface RawOrderRow {
  id: string;
  order_no: string;
  status: string;
  campaign_id: string | null;
  customer_name: string;
  shipping_method: string;
  total_amount: number;
  subtotal: number;
  tracking_number: string | null;
  created_at: string;
  order_items?: Array<{
    product_title: string;
    quantity: number;
    unit_price: number;
    custom_note?: string;
  }>;
}

export async function POST(request: Request) {
  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "查單服務尚未完成環境變數設定。" },
      { status: 503 }
    );
  }

  // 分散式速率限制防暴力猜測（同 IP 每 5 分鐘最多 10 次）
  const ip = getClientIp(request);
  const allowed = await checkRateLimitDistributed(supabase, `track:${ip}`, 10, 300);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: "查詢次數過多，請稍候幾分鐘再試。" },
      { status: 429 }
    );
  }

  let body: { customerName?: string; phone?: string };
  try {
    body = (await request.json()) as { customerName?: string; phone?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "無效的請求格式。" }, { status: 400 });
  }

  const customerName = (body.customerName ?? "").normalize("NFKC").trim();
  const phone = normalizeTaiwanPhone(body.phone ?? "");

  if (!customerName || phone.length < 9) {
    return NextResponse.json(
      { ok: false, error: "請同時輸入「訂購人姓名」與「下單手機號碼」進行雙重核對。" },
      { status: 400 }
    );
  }

  const { data: matchedOrders, error } = await supabase
    .from("orders")
    .select(
      "id, order_no, status, campaign_id, customer_name, shipping_method, subtotal, total_amount, tracking_number, created_at, order_items(product_title, quantity, unit_price, custom_note)"
    )
    .eq("customer_phone", phone)
    .eq("customer_name", customerName)
    .order("created_at", { ascending: false })
    .limit(20);

  const rows = (matchedOrders ?? []) as RawOrderRow[];

  if (error || rows.length === 0) {
    return NextResponse.json(
      { ok: false, error: "查無符合的訂單，請確認訂購人姓名與下單手機號碼是否與下單時一致。" },
      { status: 404 }
    );
  }

  // 若有檔期累單，同步彙整每個檔期累計的所有有效加單
  const campaignIds = Array.from(
    new Set(rows.map((r) => r.campaign_id).filter((id): id is string => Boolean(id)))
  );

  const campaignBatchById = new Map<
    string,
    {
      campaignName: string;
      campaignStatus: string;
      orderCount: number;
      allOrderNos: string[];
      combinedSubtotal: number;
      freeShippingThreshold: number;
      combinedItems: Array<{ title: string; quantity: number; unitPrice: number }>;
    }
  >();

  if (campaignIds.length > 0) {
    const [campsRes, settingsRes] = await Promise.all([
      supabase.from("campaigns").select("id, name, status").in("id", campaignIds),
      supabase
        .from("store_settings")
        .select("free_shipping_threshold")
        .eq("id", 1)
        .maybeSingle(),
    ]);

    const freeThreshold = settingsRes.data?.free_shipping_threshold ?? 1500;
    const camps = (campsRes.data ?? []) as Array<{ id: string; name: string; status: string }>;

    for (const camp of camps) {
      const validOrders = rows.filter(
        (r) => r.campaign_id === camp.id && r.status !== "cancelled" && r.status !== "expired"
      );
      if (validOrders.length === 0) continue;

      const mergedItemMap = new Map<
        string,
        { title: string; quantity: number; unitPrice: number }
      >();
      let combinedSubtotal = 0;

      for (const bo of validOrders) {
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

      campaignBatchById.set(camp.id, {
        campaignName: camp.name,
        campaignStatus: camp.status,
        orderCount: validOrders.length,
        allOrderNos: validOrders.map((b) => b.order_no),
        combinedSubtotal,
        freeShippingThreshold: freeThreshold,
        combinedItems: Array.from(mergedItemMap.values()),
      });
    }
  }

  // 嚴格遮罩：僅回傳遮罩姓名、單號、狀態、物流單號與品項，絕不回傳手機、地址、Email、統編
  const seenCampaign = new Set<string>();
  const orders = rows.map((order) => {
    let campaignBatch = null;
    if (order.campaign_id && !seenCampaign.has(order.campaign_id)) {
      seenCampaign.add(order.campaign_id);
      campaignBatch = campaignBatchById.get(order.campaign_id) ?? null;
    }

    return {
      orderNo: order.order_no,
      maskedName: maskName(order.customer_name),
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status] ?? order.status,
      shippingLabel: SHIPPING_LABELS[order.shipping_method] ?? order.shipping_method,
      totalAmount: order.total_amount,
      trackingNumber: order.tracking_number || "",
      createdAt: order.created_at,
      items: order.order_items ?? [],
      campaignBatch,
    };
  });

  return NextResponse.json({
    ok: true,
    orders,
  });
}
