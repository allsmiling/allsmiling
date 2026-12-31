import { NextResponse } from "next/server";
import { getSupabaseServiceClient } from "@/lib/supabase/admin";
import {
  getExpectedPreviewCookieValue,
  PREVIEW_COOKIE_NAME,
  verifyPreviewToken,
} from "@/lib/preview";

function attachPreviewCookie(res: NextResponse, value: string, maxAgeSeconds: number) {
  res.cookies.set(PREVIEW_COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

// POST /api/preview：由已登入 /admin 的管理員（驗證 Supabase JWT + admin_users 白名單）一鍵啟用 24h 預覽通行證，免設定 Vercel 環境變數
export async function POST(request: Request) {
  const supabase = getSupabaseServiceClient();
  const expectedCookie = getExpectedPreviewCookieValue();
  if (!supabase || !expectedCookie) {
    return NextResponse.json(
      { ok: false, error: "伺服器尚未完成 Supabase 金鑰設定。" },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return NextResponse.json({ ok: false, error: "請先登入管理員後台。" }, { status: 401 });
  }

  const { data: userData, error: userErr } = await supabase.auth.getUser(token);
  const email = userData?.user?.email?.toLowerCase() ?? "";
  if (userErr || !email) {
    return NextResponse.json({ ok: false, error: "登入憑證無效，請重新登入後台。" }, { status: 401 });
  }

  const { data: adminRow } = await supabase
    .from("admin_users")
    .select("email")
    .ilike("email", email)
    .maybeSingle();

  if (!adminRow) {
    return NextResponse.json({ ok: false, error: "無管理員權限。" }, { status: 403 });
  }

  const res = NextResponse.json({ ok: true });
  attachPreviewCookie(res, expectedCookie, 60 * 60 * 24);
  return res;
}

// GET /api/preview?exit=1 或 ?token=...
export async function GET(request: Request) {
  const url = new URL(request.url);
  const exit = url.searchParams.get("exit");
  const token = url.searchParams.get("token") ?? "";
  const redirectPath = url.searchParams.get("next") || "/shop";
  const safeNext =
    redirectPath.startsWith("/") && !redirectPath.startsWith("//")
      ? redirectPath
      : "/shop";

  if (exit === "1") {
    const res = NextResponse.redirect(new URL(safeNext, url.origin));
    attachPreviewCookie(res, "", 0);
    return res;
  }

  const expectedCookie = getExpectedPreviewCookieValue();
  if (!expectedCookie || !verifyPreviewToken(token)) {
    return NextResponse.json(
      { ok: false, error: "內部預覽通關碼不正確或未啟用；請直接從 /admin 點擊「預覽草稿測試」。" },
      { status: 401 }
    );
  }

  const res = NextResponse.redirect(new URL(safeNext, url.origin));
  attachPreviewCookie(res, expectedCookie, 60 * 60 * 24);
  return res;
}
