import crypto from "node:crypto";
import { cookies } from "next/headers";

export const PREVIEW_COOKIE_NAME = "all_smiling_preview";

function getPreviewTokenSecret(): string | null {
  const token = process.env.PREVIEW_ACCESS_TOKEN?.trim();
  return token && token.length >= 6 ? token : null;
}

// 簽章金鑰：優先用 PREVIEW_ACCESS_TOKEN，未設定時自動沿用 Vercel 既有的 SUPABASE_SERVICE_ROLE_KEY（純伺服器端）
function getSigningSecret(): string | null {
  return (
    getPreviewTokenSecret() ??
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ??
    null
  );
}

export function computePreviewCookieValue(secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update("all-smiling-preview-v1")
    .digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyPreviewToken(candidate: string): boolean {
  const secret = getPreviewTokenSecret();
  if (!secret || !candidate) return false;
  return safeEqual(candidate.trim(), secret);
}

export function getExpectedPreviewCookieValue(): string | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  return computePreviewCookieValue(secret);
}

export async function isPreviewModeActive(): Promise<boolean> {
  const expected = getExpectedPreviewCookieValue();
  if (!expected) return false;
  const store = await cookies();
  const raw = store.get(PREVIEW_COOKIE_NAME)?.value;
  if (!raw) return false;
  return safeEqual(raw, expected);
}
