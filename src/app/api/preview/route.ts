import { NextResponse } from "next/server";
import {
  getExpectedPreviewCookieValue,
  PREVIEW_COOKIE_NAME,
  verifyPreviewToken,
} from "@/lib/preview";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const exit = url.searchParams.get("exit");
  const token = url.searchParams.get("token") ?? "";
  const redirectPath = url.searchParams.get("next") || "/shop";
  const safeNext = redirectPath.startsWith("/") && !redirectPath.startsWith("//")
    ? redirectPath
    : "/shop";

  if (exit === "1") {
    const res = NextResponse.redirect(new URL(safeNext, url.origin));
    res.cookies.set(PREVIEW_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    return res;
  }

  const expectedCookie = getExpectedPreviewCookieValue();
  if (!expectedCookie) {
    return NextResponse.json(
      {
        ok: false,
        error: "尚未在 Vercel 設定 PREVIEW_ACCESS_TOKEN 環境變數（至少 6 碼）。",
      },
      { status: 503 }
    );
  }

  if (!verifyPreviewToken(token)) {
    return NextResponse.json(
      { ok: false, error: "內部預覽通關碼不正確。" },
      { status: 401 }
    );
  }

  const res = NextResponse.redirect(new URL(safeNext, url.origin));
  res.cookies.set(PREVIEW_COOKIE_NAME, expectedCookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24, // 24 小時自動失效
  });
  return res;
}
