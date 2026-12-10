"use client";

import { useEffect, useState } from "react";
import { IconHeart } from "@/components/Icons";

const STORAGE_KEY = "all_smiling_wished_ids_v1";

export function ArchiveWishButton({
  productId,
  initialCount,
}: {
  productId: string;
  initialCount: number;
}) {
  const [count, setCount] = useState(initialCount);
  const [wished, setWished] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const ids = JSON.parse(raw) as string[];
        if (Array.isArray(ids) && ids.includes(productId)) {
          setWished(true);
        }
      }
    } catch {
      // ignore
    }
  }, [productId]);

  async function handleWish() {
    if (wished || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/products/wish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId }),
      });
      const data = (await res.json()) as { ok?: boolean; wishCount?: number };
      if (res.ok && data.ok && typeof data.wishCount === "number") {
        setCount(data.wishCount);
        setWished(true);
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          const prev = raw ? (JSON.parse(raw) as string[]) : [];
          const next = Array.from(new Set([...(Array.isArray(prev) ? prev : []), productId]));
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      } else if (res.status === 429) {
        setWished(true);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <button
      type="button"
      disabled={wished || submitting}
      onClick={() => void handleWish()}
      className={`mt-2 inline-flex w-full items-center justify-center gap-1.5 border py-1.5 text-[11px] tracking-[0.1em] transition cursor-pointer ${
        wished
          ? "border-[var(--accent-camel)] bg-[var(--bg-band)] text-[var(--ink-main)] cursor-default"
          : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-main)] hover:border-[var(--ink-main)]"
      }`}
    >
      <IconHeart className="h-3.5 w-3.5" />
      <span>
        {wished ? `已許願再開團（${count}）` : `許願再開團（${count}）`}
      </span>
    </button>
  );
}
