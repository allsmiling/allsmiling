"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CAMPAIGN_STATUS_LABELS,
  STATUS_LABELS,
  type CampaignRow,
  type ProductStatus,
} from "@/types/shop";
import { uploadProductImage, type DiamondRotateAngle } from "@/lib/imageUpload";
import { IconClose } from "@/components/Icons";

interface BulkUploadProductsModalProps {
  supabase: SupabaseClient;
  availableCategories: string[];
  campaigns: CampaignRow[];
  onClose: () => void;
  onCompleted: () => Promise<void>;
  showToast: (msg: string) => void;
}

interface BulkItemRow {
  localId: string;
  file: File;
  previewUrl: string;
  title: string;
  price: string;
  stock: string;
  diamondRotate: DiamondRotateAngle;
  uploadState: "pending" | "uploading" | "done" | "error";
  errorMsg?: string;
}

function fileNameToTitle(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

function generateBulkSlug(title: string, index: number): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const suffix = Math.random().toString(36).slice(2, 6);
  return ascii
    ? `${ascii}-${suffix}`
    : `cny-${Date.now().toString(36)}-${index + 1}-${suffix}`;
}

export function BulkUploadProductsModal({
  supabase,
  availableCategories,
  campaigns,
  onClose,
  onCompleted,
  showToast,
}: BulkUploadProductsModalProps) {
  const defaultCategory =
    availableCategories.find((c) => c.includes("春聯")) ??
    availableCategories[0] ??
    "春聯・紅包";

  const [category, setCategory] = useState(defaultCategory);
  const [campaignId, setCampaignId] = useState(
    campaigns.find((c) => c.status === "open")?.id ?? ""
  );
  const [status, setStatus] = useState<ProductStatus>("preorder");
  const [defaultPrice, setDefaultPrice] = useState("100");
  const [defaultOriginalPrice, setDefaultOriginalPrice] = useState("");
  const [defaultStock, setDefaultStock] = useState("50");
  const [defaultMaxQty, setDefaultMaxQty] = useState("");
  const [defaultDiamondRotate, setDefaultDiamondRotate] = useState<DiamondRotateAngle>(0);
  const [tagsText, setTagsText] = useState("2027春聯");
  const [shipWindow, setShipWindow] = useState("");
  const [description, setDescription] = useState("");
  const [careNote, setCareNote] = useState("");
  const [allowCustomNote, setAllowCustomNote] = useState(false);

  const [rows, setRows] = useState<BulkItemRow[]>([]);
  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState("");

  useEffect(() => {
    return () => {
      rows.forEach((r) => URL.revokeObjectURL(r.previewUrl));
    };
    // 僅於元件卸載時釋放預覽網址
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSelectFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newRows: BulkItemRow[] = Array.from(files).map((file, idx) => ({
      localId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      title: fileNameToTitle(file.name) || `春聯款式 ${rows.length + idx + 1}`,
      price: defaultPrice,
      stock: defaultStock,
      diamondRotate: defaultDiamondRotate,
      uploadState: "pending",
    }));

    setRows((prev) => [...prev, ...newRows]);
    e.target.value = "";
  }

  function applyDefaultsToPending() {
    setRows((prev) =>
      prev.map((r) =>
        r.uploadState === "done"
          ? r
          : {
              ...r,
              price: defaultPrice,
              stock: defaultStock,
              diamondRotate: defaultDiamondRotate,
            }
      )
    );
    showToast("已將共用售價、庫存與斗方菱形設定套用到全部待上架款式");
  }

  function applyDiamondToAllPending(angle: DiamondRotateAngle) {
    setDefaultDiamondRotate(angle);
    setRows((prev) =>
      prev.map((r) => (r.uploadState === "done" ? r : { ...r, diamondRotate: angle }))
    );
  }

  function removeRow(localId: string) {
    setRows((prev) => {
      const target = prev.find((r) => r.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((r) => r.localId !== localId);
    });
  }

  function updateRow(localId: string, patch: Partial<BulkItemRow>) {
    setRows((prev) => prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)));
  }

  async function handleStartBatchUpload() {
    const pendingRows = rows.filter((r) => r.uploadState !== "done");
    if (pendingRows.length === 0) {
      showToast("請先選取至少一張春聯照片");
      return;
    }

    const emptyTitle = pendingRows.find((r) => !r.title.trim());
    if (emptyTitle) {
      showToast("有款式尚未填寫商品名稱，請補齊後再上架");
      return;
    }

    const parsedTags = tagsText
      .split(/[,，、\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const origPriceParsed = defaultOriginalPrice.trim()
      ? Number.parseInt(defaultOriginalPrice.trim(), 10)
      : null;
    const originalPriceNum =
      origPriceParsed !== null && Number.isFinite(origPriceParsed) && origPriceParsed > 0
        ? origPriceParsed
        : null;

    const maxQtyParsed = defaultMaxQty.trim()
      ? Number.parseInt(defaultMaxQty.trim(), 10)
      : null;
    const maxQtyNum =
      maxQtyParsed !== null && Number.isFinite(maxQtyParsed) && maxQtyParsed >= 1
        ? maxQtyParsed
        : null;

    setRunning(true);
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < pendingRows.length; i++) {
      const row = pendingRows[i];
      setProgressText(
        `正在壓縮去定位並上架第 ${i + 1} / ${pendingRows.length} 款：${row.title.trim()}`
      );
      updateRow(row.localId, { uploadState: "uploading", errorMsg: undefined });

      try {
        const imageUrl = await uploadProductImage(supabase, row.file, {
          diamondRotate: row.diamondRotate,
        });
        const priceNum = Math.max(0, Number.parseInt(row.price, 10) || 0);
        const stockNum = Math.max(0, Number.parseInt(row.stock, 10) || 0);
        const cleanTitle = row.title.trim();

        const { error } = await supabase.from("products").insert({
          title: cleanTitle,
          subtitle: "",
          slug: generateBulkSlug(cleanTitle, i),
          category,
          tags: parsedTags,
          campaign_id: campaignId || null,
          status,
          price: priceNum,
          original_price: originalPriceNum,
          max_qty_per_order: maxQtyNum,
          stock: stockNum,
          is_featured: false,
          allow_custom_note: allowCustomNote,
          estimated_ship_window: shipWindow.trim(),
          care_note: careNote.trim(),
          description: description.trim(),
          season_tag: "2027-cny",
          images: [imageUrl],
        });

        if (error) {
          throw new Error(error.message);
        }

        successCount += 1;
        updateRow(row.localId, { uploadState: "done" });
      } catch (err) {
        failCount += 1;
        const msg = err instanceof Error ? err.message : "上傳失敗";
        updateRow(row.localId, { uploadState: "error", errorMsg: msg });
      }
    }

    setRunning(false);
    setProgressText("");
    await onCompleted();

    if (failCount === 0) {
      showToast(`批次上架完成！已成功建立 ${successCount} 款商品`);
      onClose();
    } else {
      showToast(
        `已完成 ${successCount} 款，有 ${failCount} 款失敗（已保留在列表，可再按一次重試失敗項目）`
      );
    }
  }

  const doneCount = rows.filter((r) => r.uploadState === "done").length;
  const remainingCount = rows.length - doneCount;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !running) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-5 pt-5 sm:px-6 sm:pt-6 space-y-5 shadow-xl">
        {/* 頂部標題 */}
        <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-3">
          <div>
            <div className="text-[10px] tracking-[0.2em] text-[var(--accent-camel)] uppercase">
              BULK UPLOAD
            </div>
            <h3 className="font-editorial text-base tracking-[0.1em] text-[var(--ink-main)]">
              批次多款上架（一次全選多張照片，自動壓縮去定位）
            </h3>
          </div>
          <button
            type="button"
            aria-label="關閉批次上架視窗"
            disabled={running}
            onClick={onClose}
            className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-main)] disabled:opacity-40 cursor-pointer"
          >
            <IconClose className="h-5 w-5" />
          </button>
        </div>

        {/* 步驟 1：共用設定（只需填一次） */}
        <section className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 space-y-3 text-xs">
          <div className="font-bold text-[var(--ink-main)]">
            步驟 1｜填寫共用設定（套用到這次選取的全部款式）
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">商品分類</span>
              <select
                disabled={running}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
              >
                {Array.from(new Set([...availableCategories, category])).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">所屬檔期</span>
              <select
                disabled={running}
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
              >
                <option value="">不參與檔期（一般單筆結帳）</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{CAMPAIGN_STATUS_LABELS[c.status]}）
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">上架狀態</span>
              <select
                disabled={running}
                value={status}
                onChange={(e) => setStatus(e.target.value as ProductStatus)}
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
              >
                {(["preorder", "in_stock", "draft"] as ProductStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">預設售價（NT$）*</span>
              <input
                type="number"
                min={0}
                disabled={running}
                value={defaultPrice}
                onChange={(e) => setDefaultPrice(e.target.value)}
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-sm outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">預設庫存（每款）*</span>
              <input
                type="number"
                min={0}
                disabled={running}
                value={defaultStock}
                onChange={(e) => setDefaultStock(e.target.value)}
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-sm outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">定價刪除線（選填）</span>
              <input
                type="number"
                min={0}
                disabled={running}
                value={defaultOriginalPrice}
                onChange={(e) => setDefaultOriginalPrice(e.target.value)}
                placeholder="留空不顯示"
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-sm outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">商品標籤（逗號隔開）</span>
              <input
                type="text"
                disabled={running}
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="例：2027春聯, 斗方"
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">單筆限購（選填）</span>
              <input
                type="number"
                min={1}
                disabled={running}
                value={defaultMaxQty}
                onChange={(e) => setDefaultMaxQty(e.target.value)}
                placeholder="留空不限購"
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-sm outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">預計出貨期（選填）</span>
              <input
                type="text"
                disabled={running}
                value={shipWindow}
                onChange={(e) => setShipWindow(e.target.value)}
                placeholder="例：截單後約 7–10 工作天"
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="block text-[var(--ink-main)]">共用商品說明（尺寸、紙質等）</span>
              <textarea
                rows={2}
                disabled={running}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="例：尺寸 15×15cm 台灣印製厚磅春聯斗方..."
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
              />
            </label>
            <div className="space-y-2">
              <label className="space-y-1 block">
                <span className="block text-[var(--ink-main)]">保養／張貼提醒（選填）</span>
                <input
                  type="text"
                  disabled={running}
                  value={careNote}
                  onChange={(e) => setCareNote(e.target.value)}
                  placeholder="例：建議使用無痕膠帶張貼"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                />
              </label>
              <label className="inline-flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={allowCustomNote}
                  onChange={(e) => setAllowCustomNote(e.target.checked)}
                />
                <span>開啟客製化備註欄</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line-soft)] pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-[var(--ink-main)]">斗方菱形呈現（白底縮放 45°）：</span>
              {(
                [
                  { angle: 0 as const, label: "原圖不轉" },
                  { angle: -45 as const, label: "全部左轉 45° 成菱形" },
                  { angle: 45 as const, label: "全部右轉 45° 成菱形" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.angle}
                  type="button"
                  disabled={running}
                  onClick={() => applyDiamondToAllPending(opt.angle)}
                  className={`border px-2.5 py-1 text-xs cursor-pointer ${
                    defaultDiamondRotate === opt.angle
                      ? "border-[var(--ink-main)] bg-[var(--accent-butter)] font-bold text-[var(--ink-main)]"
                      : "border-[var(--line-soft)] bg-[var(--bg-canvas)] text-[var(--ink-muted)] hover:border-[var(--ink-main)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {rows.length > 0 && (
              <button
                type="button"
                disabled={running}
                onClick={applyDefaultsToPending}
                className="border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--ink-main)] hover:bg-[var(--accent-butter)] disabled:opacity-40 cursor-pointer"
              >
                同步售價／庫存到下方全部
              </button>
            )}
          </div>
        </section>

        {/* 步驟 2：一次全選多張照片 */}
        <section className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[var(--ink-main)]">
              步驟 2｜一次全選照片（已選 {rows.length} 款，建議每張圖片檔名先取好品名）
            </span>
          </div>

          <input
            type="file"
            accept="image/*"
            multiple
            disabled={running}
            onChange={handleSelectFiles}
            className="block w-full border border-dashed border-[var(--ink-main)]/50 bg-[var(--bg-surface)] px-3.5 py-4 text-xs text-[var(--ink-muted)] file:mr-3 file:border-0 file:bg-[var(--ink-main)] file:px-4 file:py-2 file:text-xs file:font-bold file:text-[var(--bg-canvas)] cursor-pointer"
          />

          {rows.length > 0 && (
            <div className="space-y-2">
              {rows.map((row, idx) => (
                <div
                  key={row.localId}
                  className={`flex flex-wrap items-center gap-2.5 border p-2.5 ${
                    row.uploadState === "done"
                      ? "border-emerald-600/40 bg-emerald-50/40"
                      : row.uploadState === "error"
                        ? "border-[var(--accent-cny)]/50 bg-[#FAF1F0]"
                        : "border-[var(--line-soft)] bg-[var(--bg-surface)]"
                  }`}
                >
                  <span className="w-6 shrink-0 text-center text-[11px] font-bold text-[var(--ink-muted)]">
                    {idx + 1}
                  </span>
                  <div className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden border border-[var(--line-soft)] bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={row.previewUrl}
                      alt={row.title}
                      className={`h-full w-full object-cover transition-transform ${
                        row.diamondRotate === -45
                          ? "scale-[0.62] -rotate-45"
                          : row.diamondRotate === 45
                            ? "scale-[0.62] rotate-45"
                            : ""
                      }`}
                    />
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5 text-[10px]">
                    {(
                      [
                        { angle: 0 as const, label: "原" },
                        { angle: -45 as const, label: "左45°" },
                        { angle: 45 as const, label: "右45°" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.angle}
                        type="button"
                        disabled={running || row.uploadState === "done"}
                        onClick={() => updateRow(row.localId, { diamondRotate: opt.angle })}
                        className={`border px-1.5 py-1 cursor-pointer disabled:opacity-40 ${
                          row.diamondRotate === opt.angle
                            ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                            : "border-[var(--line-soft)] bg-[var(--bg-canvas)] text-[var(--ink-muted)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    disabled={running || row.uploadState === "done"}
                    value={row.title}
                    onChange={(e) => updateRow(row.localId, { title: e.target.value })}
                    placeholder="商品名稱 *"
                    className="min-w-[160px] flex-1 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent-camel)] disabled:opacity-60"
                  />

                  <div className="flex items-center gap-1.5">
                    <label className="flex items-center gap-1">
                      <span className="text-[11px] text-[var(--ink-muted)]">$</span>
                      <input
                        type="number"
                        min={0}
                        disabled={running || row.uploadState === "done"}
                        value={row.price}
                        onChange={(e) => updateRow(row.localId, { price: e.target.value })}
                        className="w-16 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs outline-none disabled:opacity-60"
                      />
                    </label>

                    <label className="flex items-center gap-1">
                      <span className="text-[11px] text-[var(--ink-muted)]">庫存</span>
                      <input
                        type="number"
                        min={0}
                        disabled={running || row.uploadState === "done"}
                        value={row.stock}
                        onChange={(e) => updateRow(row.localId, { stock: e.target.value })}
                        className="w-16 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs outline-none disabled:opacity-60"
                      />
                    </label>
                  </div>

                  {row.uploadState === "done" ? (
                    <span className="shrink-0 px-2 text-[11px] font-bold text-emerald-700">
                      已上架
                    </span>
                  ) : row.uploadState === "uploading" ? (
                    <span className="shrink-0 px-2 text-[11px] text-[var(--accent-camel)]">
                      上傳中...
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => removeRow(row.localId)}
                      className="shrink-0 px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:text-[var(--accent-cny)] cursor-pointer"
                    >
                      移除
                    </button>
                  )}

                  {row.errorMsg && (
                    <div className="w-full pl-8 text-[11px] text-[var(--accent-cny)]">
                      錯誤：{row.errorMsg}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 進度提示 */}
        {running && (
          <div className="border border-[var(--ink-main)] bg-[var(--accent-butter)]/55 px-4 py-3 text-xs font-bold text-[var(--ink-main)]">
            {progressText || "正在處理批次上架，請勿關閉視窗..."}
          </div>
        )}

        {/* 底部固定操作列 */}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line-soft)] bg-[var(--bg-canvas)] pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs">
          <span className="text-[var(--ink-muted)]">
            {rows.length > 0
              ? `共選 ${rows.length} 款（已完成 ${doneCount}・待上架 ${remainingCount}）`
              : "尚未選取照片"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={running}
              onClick={onClose}
              className="min-h-[42px] border border-[var(--line-soft)] px-4 py-2 text-[var(--ink-muted)] disabled:opacity-40 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={running || remainingCount === 0}
              onClick={() => void handleStartBatchUpload()}
              className="min-h-[42px] rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] px-6 py-2 font-bold tracking-[0.12em] text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
            >
              {running
                ? "批次上架中..."
                : `開始批次上架（${remainingCount} 款）`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
