import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseServiceClient } from "@/lib/supabase/admin";

/**
 * 後端驗證管理員權限後，執行 48 小時逾期未回報訂單自動釋放庫存
 * 遵循資安規範：絕不只靠前端隱藏按鈕，必須於後端 API 驗證 Bearer JWT 與管理員白名單
 */
export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token) {
    return NextResponse.json({ ok: false, error: "未提供管理員登入憑證" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceClient = getSupabaseServiceClient();

  if (!supabaseUrl || !supabaseAnonKey || !serviceClient) {
    return NextResponse.json({ ok: false, error: "伺服器環境變數尚未完成設定" }, { status: 503 });
  }

  // 1. 驗證使用者 JWT 真實性
  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error: userErr,
  } = await authClient.auth.getUser(token);

  if (userErr || !user?.email) {
    return NextResponse.json({ ok: false, error: "登入憑證無效或已過期" }, { status: 401 });
  }

  // 2. 驗證是否在 admin_users 白名單中
  const { data: adminRow } = await serviceClient
    .from("admin_users")
    .select("email")
    .eq("email", user.email.toLowerCase())
    .maybeSingle();

  if (!adminRow) {
    return NextResponse.json({ ok: false, error: "權限不足：非授權管理員" }, { status: 403 });
  }

  // 3. 呼叫原子化逾期釋放函式
  const { data: releasedCount, error: rpcErr } = await serviceClient.rpc(
    "release_expired_orders"
  );

  if (rpcErr) {
    return NextResponse.json(
      { ok: false, error: `釋放逾期訂單失敗：${rpcErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    releasedCount: typeof releasedCount === "number" ? releasedCount : 0,
  });
}
