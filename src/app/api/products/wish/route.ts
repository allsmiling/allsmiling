import { NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase/admin";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";

export async function POST(request: Request) {
  let body: { productId?: string };
  try {
    body = (await request.json()) as { productId?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "無效的請求格式" }, { status: 400 });
  }

  const productId = (body.productId ?? "").trim();
  if (!productId) {
    return NextResponse.json({ ok: false, error: "缺少商品編號" }, { status: 400 });
  }

  // 同 IP 對同一件作品每小時最多許願 1 次
  const ip = getClientIp(request);
  if (!checkRateLimit(`wish:${ip}:${productId}`, 1, 60 * 60 * 1000)) {
    return NextResponse.json(
      { ok: false, error: "這件作品您剛剛已經許願過囉！" },
      { status: 429 }
    );
  }

  const supabase = getSupabaseServiceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "伺服器尚未完成設定" }, { status: 503 });
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("products")
    .select("id, wish_count, status")
    .eq("id", productId)
    .eq("status", "archive")
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json({ ok: false, error: "找不到該作品集項目" }, { status: 404 });
  }

  const nextCount = (existing.wish_count ?? 0) + 1;
  const { error: updErr } = await supabase
    .from("products")
    .update({ wish_count: nextCount })
    .eq("id", productId);

  if (updErr) {
    return NextResponse.json({ ok: false, error: "許願計數更新失敗" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, wishCount: nextCount });
}
