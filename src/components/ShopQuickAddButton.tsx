"use client";

import Link from "next/link";
import { useCart } from "@/components/CartProvider";
import type { CampaignRow, ProductRow } from "@/types/shop";

export function ShopQuickAddButton({
  product,
  storePaused,
  campaign,
  allowDraftPreview = false,
}: {
  product: ProductRow;
  storePaused: boolean;
  campaign?: CampaignRow | null;
  allowDraftPreview?: boolean;
}) {
  const { addItem } = useCart();

  const isSoldOut = product.status === "sold_out" || product.stock === 0;
  const isCampaignClosed = Boolean(campaign && campaign.status !== "open");
  const isDraftPreviewBuyable = allowDraftPreview && product.status === "draft";
  const isBuyable =
    !storePaused &&
    !isCampaignClosed &&
    !isSoldOut &&
    (product.status === "in_stock" || product.status === "preorder" || isDraftPreviewBuyable);

  if (!isBuyable) {
    return (
      <div className="pt-1.5 text-xs text-[var(--ink-muted)]">
        {storePaused
          ? "暫停接單中"
          : isCampaignClosed
            ? "本檔期已結單"
            : "已售罄"}
      </div>
    );
  }

  if (product.allow_custom_note) {
    return (
      <Link
        href={`/product/${product.slug}`}
        className="mt-2 flex min-h-[42px] w-full items-center justify-center border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2 py-2 text-center text-xs tracking-[0.08em] text-[var(--ink-main)] transition hover:border-[var(--ink-main)]"
      >
        前往填寫客製
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        const cartStatus =
          product.status === "in_stock"
            ? "in_stock"
            : product.status === "preorder" || isDraftPreviewBuyable
              ? "preorder"
              : null;
        if (!cartStatus) return;
        addItem(
          {
            productId: product.id,
            slug: product.slug,
            title: product.title,
            price: product.price,
            maxStock: product.stock,
            maxQtyPerOrder: product.max_qty_per_order ?? null,
            status: cartStatus,
            image: product.images[0] ?? null,
            campaignId: campaign?.id ?? product.campaign_id ?? null,
            campaignName: campaign?.name ?? null,
          },
          1,
          ""
        );
      }}
      className="mt-2 flex min-h-[42px] w-full items-center justify-center border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-2 py-2 text-center text-xs tracking-[0.08em] text-[var(--ink-main)] transition hover:bg-[var(--accent-butter)] cursor-pointer"
    >
      {isDraftPreviewBuyable
        ? "＋ 測試加入提籃（草稿）"
        : campaign
          ? "＋ 加入檔期累單"
          : "＋ 加入提籃"}
    </button>
  );
}
