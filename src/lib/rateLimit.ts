import type { SupabaseClient } from "@supabase/supabase-js";

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const current = buckets.get(key) ?? { timestamps: [] };
  const recent = current.timestamps.filter((ts) => ts > cutoff);

  if (recent.length >= limit) {
    buckets.set(key, { timestamps: recent });
    return false;
  }

  recent.push(now);
  buckets.set(key, { timestamps: recent });
  return true;
}

/**
 * 跨 Vercel Serverless 實例的分散式速率限制（透過 Supabase public.check_rate_limit RPC）
 * 若尚未執行 Migration 則自動降級為記憶體限流，不中斷服務。
 */
export async function checkRateLimitDistributed(
  supabase: SupabaseClient | null,
  key: string,
  limit: number,
  windowSeconds: number
): Promise<boolean> {
  if (supabase) {
    try {
      const { data, error } = await supabase.rpc("check_rate_limit", {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (!error && typeof data === "boolean") {
        return data;
      }
    } catch {
      // fallback to memory below
    }
  }
  return checkRateLimit(key, limit, windowSeconds * 1000);
}

/**
 * 優先讀取 Vercel 平台覆寫之真實客戶端 IP 標頭，防止偽造 x-forwarded-for 繞過限流
 */
export function getClientIp(request: Request): string {
  const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    return vercelForwarded.split(",")[0]?.trim() || "unknown";
  }
  const realIp = request.headers.get("x-real-ip");
  if (realIp) {
    return realIp.trim();
  }
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return "unknown";
}
