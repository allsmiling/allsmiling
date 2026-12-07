"use client";

import { useState } from "react";

export function CopyShareButton({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const url = `${origin}/product/${slug}`;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center rounded-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-5 py-2.5 text-xs tracking-[0.12em] text-[var(--ink-main)] transition hover:border-[var(--ink-main)] cursor-pointer"
    >
      {copied ? "已複製商品分享連結" : "複製單品分享連結"}
    </button>
  );
}
