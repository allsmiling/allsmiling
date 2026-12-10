"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BRAND } from "@/lib/constants";
import { IconLock } from "@/components/Icons";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { SmilingLoader } from "@/components/SmilingLoader";

export default function AdminPage() {
  const supabase = getSupabaseBrowserClient();

  const [checking, setChecking] = useState(true);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function checkSession() {
      if (!supabase) {
        if (active) setChecking(false);
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user?.email) {
        if (active) {
          setAdminEmail(null);
          setChecking(false);
        }
        return;
      }

      // 強制核對 Supabase 管理員白名單（不只看已登入）
      const { data: isAdmin, error } = await supabase.rpc("is_admin");
      if (!active) return;

      if (error || !isAdmin) {
        await supabase.auth.signOut();
        setAdminEmail(null);
        setErrorMessage("此帳號不在管理員白名單內，已自動登出。");
      } else {
        setAdminEmail(session.user.email);
      }
      setChecking(false);
    }

    void checkSession();
    return () => {
      active = false;
    };
  }, [supabase]);

  async function handleLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);

    if (!supabase) {
      setErrorMessage("尚未設定 .env.local 的 NEXT_PUBLIC_SUPABASE_URL 與 NEXT_PUBLIC_SUPABASE_ANON_KEY。");
      return;
    }

    setSubmitting(true);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error || !data.user?.email) {
      setSubmitting(false);
      setErrorMessage(`登入失敗：${error?.message ?? "帳號或密碼不正確，請重新確認。"}`);
      return;
    }

    const { data: isAdmin, error: rpcError } = await supabase.rpc("is_admin");
    setSubmitting(false);

    if (rpcError) {
      await supabase.auth.signOut();
      setErrorMessage(`白名單驗證發生錯誤：${rpcError.message}`);
      return;
    }

    if (!isAdmin) {
      await supabase.auth.signOut();
      setErrorMessage(`帳號 ${data.user.email} 不在管理員白名單中，無法進入後台。`);
      return;
    }

    setAdminEmail(data.user.email);
    setPassword("");
  }

  async function handleSignOut() {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setAdminEmail(null);
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <SmilingLoader label="正在開啟工作室後台" />
      </div>
    );
  }

  if (supabase && adminEmail) {
    return (
      <AdminDashboard
        supabase={supabase}
        adminEmail={adminEmail}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-5 py-12">
      <div className="w-full max-w-sm border border-[var(--line-soft)] bg-[var(--bg-surface)] p-7 sm:p-8 space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line-soft)] text-[var(--ink-main)]">
            <IconLock className="h-4 w-4" />
          </div>
          <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
            ADMINISTRATION
          </div>
          <h1 className="font-editorial text-xl tracking-[0.12em] text-[var(--ink-main)]">
            {BRAND.nameZh} 工作室後台
          </h1>
          <p className="text-[11px] text-[var(--ink-muted)]">
            獨立管理路由・僅限授權管理員白名單登入
          </p>
        </div>

        {!supabase && (
          <div className="border border-dashed border-[var(--line-soft)] bg-[var(--bg-band)]/70 p-3.5 text-xs leading-relaxed text-[var(--ink-main)]">
            尚未偵測到 Supabase 環境變數。請先於專案建立 <code className="font-mono">.env.local</code> 填入公開 URL 與 Anon Key 後重啟開發伺服器。
          </div>
        )}

        <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="admin-email" className="block text-xs tracking-[0.1em] text-[var(--ink-main)]">
              管理員 Email
            </label>
            <input
              id="admin-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm outline-none focus:border-[var(--accent-camel)]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="admin-password" className="block text-xs tracking-[0.1em] text-[var(--ink-main)]">
              密碼
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm outline-none focus:border-[var(--accent-camel)]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !supabase}
            className="w-full rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] py-2.5 text-xs tracking-[0.18em] text-[var(--bg-canvas)] transition hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? "驗證中..." : "登入管理後台"}
          </button>
        </form>

        {errorMessage && (
          <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] p-3.5 text-xs leading-relaxed text-[var(--accent-cny)]">
            {errorMessage}
          </div>
        )}
      </div>
    </div>
  );
}
