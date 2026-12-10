"use client";

import Link from "next/link";
import { useCart } from "@/components/CartProvider";
import type { ProductRow } from "@/types/shop";

export function ShopQuickAddButton({
  product,
  storePaused,
}: {
  product: ProductRow;
  storePaused: boolean;
}) {
  const { addItem } = useCart();

  const isSoldOut = product.status === "sold_out" || product.stock === 0;
  const isBuyable =
    !storePaused &&
    !isSoldOut &&
    (product.status === "in_stock" || product.status === "preorder");

  if (!isBuyable) {
    return (
      <div className="pt-1.5 text-[11px] text-[var(--ink-muted)]">
        {storePaused ? "暫停接單中" : "已售罄"}
      </div>
    );
  }

  if (product.allow_custom_note) {
    return (
      <Link
        href={`/product/${product.slug}`}
        className="mt-2 block w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] py-1.5 text-center text-[11px] tracking-[0.12em] text-[var(--ink-main)] transition hover:border-[var(--ink-main)]"
      >
        前往填寫客製
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (product.status !== "in_stock" && product.status !== "preorder") return;
        addItem(
          {
            productId: product.id,
            slug: product.slug,
            title: product.title,
            price: product.price,
            maxStock: product.stock,
            status: product.status,
            image: product.images[0] ?? null,
          },
          1,
          ""
        );
      }}
      className="mt-2 block w-full border border-[var(--ink-main)] bg-[var(--bg-canvas)] py-1.5 text-center text-[11px] tracking-[0.12em] text-[var(--ink-main)] transition hover:bg-[var(--accent-butter)] cursor-pointer"
    >
      ＋ 加入提籃
    </button>
  );
}
