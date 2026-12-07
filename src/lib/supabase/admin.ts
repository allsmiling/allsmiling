import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * 伺服器端專用 Service Role Client（絕不可在前端使用，絕不可使用 NEXT_PUBLIC_ 前綴）
 */
export function getSupabaseServiceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    return null;
  }

  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
