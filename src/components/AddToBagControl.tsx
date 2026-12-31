"use client";

import { useState } from "react";
import { useCart } from "@/components/CartProvider";
import { IconBag } from "@/components/Icons";
import type { CampaignRow, ProductRow } from "@/types/shop";

export function AddToBagControl({
  product,
  storePaused = false,
  campaign = null,
  allowDraftPreview = false,
}: {
  product: ProductRow;
  storePaused?: boolean;
  campaign?: CampaignRow | null;
  allowDraftPreview?: boolean;
}) {
  const { addItem } = useCart();
  const [qty, setQty] = useState(1);
  const [customNote, setCustomNote] = useState("");
  const [perItemNotes, setPerItemNotes] = useState<string[]>([""]);
  const [sameForAll, setSameForAll] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const isCampaignClosed = Boolean(campaign && campaign.status !== "open");
  const isDraftPreviewBuyable = allowDraftPreview && product.status === "draft";
  const maxAllowed =
    product.max_qty_per_order && product.max_qty_per_order > 0
      ? Math.min(product.stock, product.max_qty_per_order)
      : product.stock;
  const isBuyable =
    !storePaused &&
    !isCampaignClosed &&
    (product.status === "in_stock" || product.status === "preorder" || isDraftPreviewBuyable) &&
    product.stock > 0;

  const customLabel = product.custom_note_label?.trim() || "客製化備註";
  const customPlaceholder =
    product.custom_note_placeholder?.trim() || "例如：客製文字、指定色系或似顏繪說明";
  const isCustomRequired = Boolean(product.allow_custom_note && product.custom_note_required);
  const isPerItemMode = Boolean(product.allow_custom_note && product.custom_note_per_item);

  function updatePerItemNote(index: number, value: string) {
    setNoteError(null);
    setPerItemNotes((prev) => {
      const next = [...prev];
      while (next.length <= index) next.push("");
      next[index] = value;
      return next;
    });
  }

  function applyFirstToAll() {
    const first = (perItemNotes[0] ?? "").trim();
    if (!first) return;
    setNoteError(null);
    setPerItemNotes(Array.from({ length: qty }, () => first));
  }

  function handleAdd() {
    if (!isBuyable) return;
    const cartStatus =
      product.status === "in_stock"
        ? "in_stock"
        : product.status === "preorder" || isDraftPreviewBuyable
          ? "preorder"
          : null;
    if (!cartStatus) return;
    setNoteError(null);

    const safeQty = Math.min(qty, maxAllowed);
    let finalNote = "";

    if (product.allow_custom_note) {
      if (isPerItemMode && safeQty > 1) {
        if (sameForAll) {
          const single = (perItemNotes[0] ?? "").trim();
          if (isCustomRequired && !single) {
            setNoteError(`請填寫「${customLabel}」再加入購物提籃。`);
            return;
          }
          finalNote = single ? `${single}（共 ${safeQty} 件相同）` : "";
        } else {
          const entries = Array.from({ length: safeQty }, (_, idx) =>
            (perItemNotes[idx] ?? "").trim()
          );
          if (isCustomRequired) {
            const missing = entries
              .map((val, idx) => (val ? null : idx + 1))
              .filter((n): n is number => n !== null);
            if (missing.length > 0) {
              setNoteError(`請填寫第 ${missing.join("、")} 件的「${customLabel}」。`);
              return;
            }
          }
          const formatted = entries
            .map((val, idx) => (val ? `${idx + 1}.${val}` : null))
            .filter((s): s is string => Boolean(s))
            .join(" ／ ");
          finalNote = formatted;
        }
      } else {
        const single = (isPerItemMode ? (perItemNotes[0] ?? "") : customNote).trim();
        if (isCustomRequired && !single) {
          setNoteError(`請填寫「${customLabel}」再加入購物提籃。`);
          return;
        }
        finalNote = single;
      }
    }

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
        customNotePerItem: isPerItemMode && safeQty > 1,
      },
      safeQty,
      finalNote.slice(0, 500)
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
        「{campaign.name}」目前已結單送印中，暫停繼續加單；如需詢問請聯繫官方 LINE@。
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
      {product.max_qty_per_order && product.max_qty_per_order > 0 && (
        <div className="border border-[var(--accent-cny)]/35 bg-[#FAF1F0] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--accent-cny)]">
          每筆訂單限購 <strong>{product.max_qty_per_order}</strong> 個；如需購買{" "}
          {product.max_qty_per_order + 1} 個以上，請分開下單。
        </div>
      )}

      {/* 若開啟多件各自填寫，將數量選擇放在上方，讓客人選完張數立刻看到對應格數 */}
      {isPerItemMode && (
        <div className="flex items-center justify-between gap-3 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2.5">
          <div className="text-xs text-[var(--ink-main)]">
            <div className="font-medium">購買數量</div>
            <div className="text-[11px] text-[var(--ink-muted)]">
              增加數量會自動展開第 1～{qty} 件各自的客製填寫欄
            </div>
          </div>
          <div className="inline-flex shrink-0 items-center border border-[var(--line-soft)] bg-[var(--bg-canvas)]">
            <button
              type="button"
              aria-label="減少數量"
              onClick={() => setQty((prev) => Math.max(1, prev - 1))}
              className="px-3.5 py-2 text-sm text-[var(--ink-main)] hover:bg-[var(--bg-band)] cursor-pointer"
            >
              −
            </button>
            <span className="min-w-[2.5rem] text-center text-xs font-bold text-[var(--ink-main)]">
              {qty}
            </span>
            <button
              type="button"
              aria-label="增加數量"
              onClick={() => setQty((prev) => Math.min(maxAllowed, prev + 1))}
              disabled={qty >= maxAllowed}
              className="px-3.5 py-2 text-sm text-[var(--ink-main)] hover:bg-[var(--bg-band)] disabled:opacity-40 cursor-pointer"
            >
              ＋
            </button>
          </div>
        </div>
      )}

      {product.allow_custom_note && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="custom-note"
              className="block text-xs tracking-[0.08em] text-[var(--ink-main)] font-medium"
            >
              {customLabel}
              {isCustomRequired ? (
                <span className="ml-1.5 text-[var(--accent-cny)]">（必填）</span>
              ) : (
                <span className="ml-1.5 font-normal text-[var(--ink-muted)]">（選填）</span>
              )}
            </label>

            {isPerItemMode && qty > 1 && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-main)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sameForAll}
                  onChange={(e) => {
                    setSameForAll(e.target.checked);
                    setNoteError(null);
                  }}
                />
                <span>全部 {qty} 件相同內容</span>
              </label>
            )}
          </div>

          {isPerItemMode && qty > 1 && !sameForAll ? (
            <div className="space-y-2 border border-[var(--line-soft)] bg-[var(--bg-band)]/35 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                <span>請分別填寫每件的客製內容（共 {qty} 件）</span>
                {(perItemNotes[0] ?? "").trim().length > 0 && (
                  <button
                    type="button"
                    onClick={applyFirstToAll}
                    className="underline text-[var(--ink-main)] hover:text-[var(--accent-camel)] cursor-pointer"
                  >
                    套用第 1 件到全部
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {Array.from({ length: qty }, (_, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="w-12 shrink-0 text-[11px] font-medium text-[var(--ink-muted)]">
                      第 {idx + 1} 件
                    </span>
                    <input
                      type="text"
                      maxLength={80}
                      value={perItemNotes[idx] ?? ""}
                      onChange={(e) => updatePerItemNote(idx, e.target.value)}
                      placeholder={customPlaceholder}
                      className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : isPerItemMode ? (
            <input
              id="custom-note"
              type="text"
              maxLength={120}
              value={perItemNotes[0] ?? ""}
              onChange={(e) => updatePerItemNote(0, e.target.value)}
              placeholder={
                qty > 1 ? `全部 ${qty} 件將套用相同內容（${customPlaceholder}）` : customPlaceholder
              }
              className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs outline-none focus:border-[var(--accent-camel)]"
            />
          ) : (
            <textarea
              id="custom-note"
              rows={2}
              maxLength={400}
              value={customNote}
              onChange={(e) => {
                setCustomNote(e.target.value);
                setNoteError(null);
              }}
              placeholder={customPlaceholder}
              className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs leading-relaxed outline-none focus:border-[var(--accent-camel)]"
            />
          )}

          {noteError && (
            <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-3 py-2 text-xs text-[var(--accent-cny)]">
              {noteError}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!isPerItemMode && (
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
        )}

        <button
          type="button"
          onClick={handleAdd}
          className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-6 py-3 text-xs tracking-[0.16em] text-[var(--ink-main)] transition hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] cursor-pointer"
        >
          <IconBag className="h-4 w-4" />
          <span>
            {isDraftPreviewBuyable
              ? "測試加入提籃（草稿）"
              : campaign
                ? "加入檔期累單提籃"
                : "加入購物提籃"}
          </span>
        </button>
      </div>
    </div>
  );
}
