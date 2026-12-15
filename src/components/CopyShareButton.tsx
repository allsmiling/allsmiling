"use client";

import { useState } from "react";
import { copyTextWithFallback } from "@/lib/clipboard";

export function CopyShareButton({ slug }: { slug: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function handleCopy() {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/product/${slug}`;
    const ok = await copyTextWithFallback(url);
    setStatus(ok ? "copied" : "failed");
    setTimeout(() => setStatus("idle"), 2600);
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="inline-flex items-center rounded-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-5 py-2.5 text-xs tracking-[0.12em] text-[var(--ink-main)] transition hover:border-[var(--ink-main)] cursor-pointer"
    >
      {status === "copied"
        ? "已複製商品分享連結"
        : status === "failed"
          ? "請直接複製上方網址列"
          : "複製單品分享連結"}
    </button>
  );
}
