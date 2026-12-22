"use client";

import { useState } from "react";
import { useCart } from "@/components/CartProvider";
import { IconBag } from "@/components/Icons";
import type { CampaignRow, ProductRow } from "@/types/shop";

export function AddToBagControl({
  product,
  storePaused = false,
  campaign = null,
}: {
  product: ProductRow;
  storePaused?: boolean;
  campaign?: CampaignRow | null;
}) {
  const { addItem } = useCart();
  const [qty, setQty] = useState(1);
  const [customNote, setCustomNote] = useState("");

  const isCampaignClosed = Boolean(campaign && campaign.status !== "open");
  const maxAllowed =
    product.max_qty_per_order && product.max_qty_per_order > 0
      ? Math.min(product.stock, product.max_qty_per_order)
      : product.stock;
  const isBuyable =
    !storePaused &&
    !isCampaignClosed &&
    (product.status === "in_stock" || product.status === "preorder") &&
    product.stock > 0;

  function handleAdd() {
    if (!isBuyable) return;
    if (product.status !== "in_stock" && product.status !== "preorder") return;
    addItem(
      {
        productId: product.id,
        slug: product.slug,
        title: product.title,
        price: product.price,
        maxStock: product.stock,
        maxQtyPerOrder: product.max_qty_per_order ?? null,
        status: product.status,
        image: product.images[0] ?? null,
        campaignId: campaign?.id ?? product.campaign_id ?? null,
        campaignName: campaign?.name ?? null,
      },
      Math.min(qty, maxAllowed),
      customNote
    );
  }

  if (storePaused) {
    return (
      <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-4 py-3 text-xs text-[var(--accent-cny)]">
        工作室目前暫停接單中，暫時無法加入提籃。
      </div>
    );
  }

  if (isCampaignClosed && campaign) {
    return (
      <div className="border border-[var(--accent-camel)] bg-[var(--bg-band)]/75 px-4 py-3 text-xs text-[var(--ink-main)]">
        「{campaign.name}」目前已截單送印中，暫停繼續加單；如需詢問請聯繫官方 LINE@。
      </div>
    );
  }

  if (!isBuyable) {
    return (
      <div className="border border-[var(--line-soft)] bg-[var(--bg-band)]/60 px-4 py-3 text-xs text-[var(--ink-muted)]">
        此商品目前無法下單（已售罄或已轉入作品集）。
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {product.allow_custom_note && (
        <div className="space-y-1.5">
          <label
            htmlFor="custom-note"
            className="block text-xs tracking-[0.1em] text-[var(--ink-main)]"
          >
            客製化備註（選填）
          </label>
          <input
            id="custom-note"
            type="text"
            maxLength={80}
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            placeholder="例如：客製文字、指定色系或似顏繪說明"
            className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs outline-none focus:border-[var(--accent-camel)]"
          />
        </div>
      )}

      {product.max_qty_per_order && product.max_qty_per_order > 0 && (
        <div className="border border-[var(--accent-cny)]/35 bg-[#FAF1F0] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--accent-cny)]">
          每筆訂單限購 <strong>{product.max_qty_per_order}</strong> 個；如需購買{" "}
          {product.max_qty_per_order + 1} 個以上，請分開下單。
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center border border-[var(--line-soft)] bg-[var(--bg-surface)]">
          <button
            type="button"
            aria-label="減少數量"
            onClick={() => setQty((prev) => Math.max(1, prev - 1))}
            className="px-3.5 py-2.5 text-sm text-[var(--ink-main)] hover:bg-[var(--bg-band)] cursor-pointer"
          >
            −
          </button>
          <span className="min-w-[2.5rem] text-center text-xs font-medium text-[var(--ink-main)]">
            {qty}
          </span>
          <button
            type="button"
            aria-label="增加數量"
            onClick={() => setQty((prev) => Math.min(maxAllowed, prev + 1))}
            disabled={qty >= maxAllowed}
            className="px-3.5 py-2.5 text-sm text-[var(--ink-main)] hover:bg-[var(--bg-band)] disabled:opacity-40 cursor-pointer"
          >
            ＋
          </button>
        </div>

        <button
          type="button"
          onClick={handleAdd}
          className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-6 py-3 text-xs tracking-[0.16em] text-[var(--ink-main)] transition hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] cursor-pointer"
        >
          <IconBag className="h-4 w-4" />
          <span>{campaign ? "加入檔期累單提籃" : "加入購物提籃"}</span>
        </button>
      </div>
    </div>
  );
}
