import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import {
  CAMPAIGN_STATUS_LABELS,
  DEFAULT_CATEGORIES,
  getCategoryLabel,
  STATUS_LABELS,
  type CampaignRow,
  type ProductRow,
  type StoreSettingsRow,
} from "@/types/shop";
import { getSupabasePublicServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceClient } from "@/lib/supabase/admin";
import { isPreviewModeActive } from "@/lib/preview";
import { ShopQuickAddButton } from "@/components/ShopQuickAddButton";
import { SmilingLoader } from "@/components/SmilingLoader";

export const metadata: Metadata = {
  title: "所有商品",
  description: "兜笑了 All Smiling 2027 春聯、手作布藝與原創文創小物線上選購。",
};

async function ShopCatalog({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; filter?: string }>;
}) {
  const params = await searchParams;
  const activeCategory = params.category ?? "all";
  const activeFilter = params.filter ?? "all";

  const previewActive = await isPreviewModeActive();
  const supabase = previewActive
    ? getSupabaseServiceClient() ?? getSupabasePublicServerClient()
    : getSupabasePublicServerClient();
  let allProducts: ProductRow[] = [];
  let storeSettings: StoreSettingsRow | null = null;
  let activeCampaigns: CampaignRow[] = [];
  let loadError: string | null = null;

  if (supabase) {
    const allowedStatuses = previewActive
      ? ["draft", "in_stock", "preorder", "sold_out"]
      : ["in_stock", "preorder", "sold_out"];
    let query = supabase
      .from("products")
      .select("*")
      .in("status", allowedStatuses)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

    if (activeFilter === "in_stock" || activeFilter === "preorder") {
      query = query.eq("status", activeFilter);
    }

    const [productsRes, settingsRes, campaignsRes] = await Promise.all([
      query,
      supabase.from("store_settings").select("*").eq("id", 1).maybeSingle(),
      supabase
        .from("campaigns")
        .select("*")
        .in("status", ["open", "printing", "settling"])
        .order("created_at", { ascending: false }),
    ]);

    if (productsRes.error) {
      loadError = productsRes.error.message;
    } else {
      allProducts = (productsRes.data ?? []) as ProductRow[];
    }

    if (settingsRes.data) {
      storeSettings = settingsRes.data as StoreSettingsRow;
    }

    if (campaignsRes.data) {
      activeCampaigns = campaignsRes.data as CampaignRow[];
    }
  }

  const campaignMap = new Map<string, CampaignRow>();
  for (const c of activeCampaigns) {
    campaignMap.set(c.id, c);
  }
  const primaryCampaign =
    activeCampaigns.find((c) => c.status === "open") ?? activeCampaigns[0] ?? null;

  // 動態組合分類篩選清單（阿棠自訂分類 + 目前商品已使用的分類）
  const dynamicCategories = Array.from(
    new Set([
      ...(storeSettings?.custom_categories?.length
        ? storeSettings.custom_categories
        : DEFAULT_CATEGORIES),
      ...allProducts.map((p) => getCategoryLabel(p.category)),
    ])
  );

  const normalizedActiveCat = getCategoryLabel(activeCategory);
  const products =
    activeCategory === "all"
      ? allProducts
      : allProducts.filter(
          (p) =>
            p.category === activeCategory ||
            getCategoryLabel(p.category) === normalizedActiveCat
        );

  return (
    <>
      {/* 暫停接單或商店公告橫幅 */}
      {storeSettings?.is_paused && (
        <div className="mt-6 border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-5 py-4 text-xs leading-relaxed text-[var(--accent-cny)]">
          <div className="font-medium tracking-[0.12em]">暫停接單公告</div>
          <p className="mt-1">{storeSettings.pause_message}</p>
        </div>
      )}

      {/* 當期檔期累單公告橫幅 */}
      {!storeSettings?.is_paused && primaryCampaign && (
        <div className="mt-6 border border-[var(--ink-main)] bg-[var(--accent-butter)]/45 px-5 py-4 text-xs leading-relaxed text-[var(--ink-main)] space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="bg-[var(--ink-main)] px-2 py-0.5 text-[11px] text-[var(--bg-canvas)]">
              {CAMPAIGN_STATUS_LABELS[primaryCampaign.status]}
            </span>
            <strong className="text-sm">{primaryCampaign.name}</strong>
          </div>
          {primaryCampaign.notice && (
            <p>{primaryCampaign.notice.replaceAll("截單", "結單")}</p>
          )}
          {(primaryCampaign.cutoff_note || primaryCampaign.ship_note) && (
            <p className="text-[var(--ink-muted)]">
              {[primaryCampaign.cutoff_note, primaryCampaign.ship_note]
                .filter(Boolean)
                .join(" ｜ ")}
            </p>
          )}
        </div>
      )}

      {!storeSettings?.is_paused && storeSettings?.announcement && (
        <div className="mt-6 border border-[var(--line-soft)] bg-[var(--bg-band)]/70 px-5 py-3.5 text-xs leading-relaxed text-[var(--ink-main)]">
          {storeSettings.announcement}
        </div>
      )}

      {/* 分類與現貨/預購篩選條 */}
      <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/shop"
            className={`rounded-full border px-4 py-1.5 text-xs tracking-[0.08em] transition ${
              activeCategory === "all"
                ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)]"
            }`}
          >
            全部商品
          </Link>
          {dynamicCategories.map((catLabel) => {
            const isSelected =
              activeCategory === catLabel || getCategoryLabel(activeCategory) === catLabel;
            return (
              <Link
                key={catLabel}
                href={`/shop?category=${encodeURIComponent(catLabel)}`}
                className={`rounded-full border px-4 py-1.5 text-xs tracking-[0.08em] transition ${
                  isSelected
                    ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                    : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)]"
                }`}
              >
                {catLabel}
              </Link>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-4 text-xs whitespace-nowrap">
          {[
            { key: "all", label: "全部狀態" },
            { key: "in_stock", label: "僅看現貨" },
            { key: "preorder", label: "預購中" },
          ].map((f) => {
            const isSelected = activeFilter === f.key;
            const query = new URLSearchParams();
            if (activeCategory !== "all") query.set("category", activeCategory);
            if (f.key !== "all") query.set("filter", f.key);
            const href = query.toString() ? `/shop?${query.toString()}` : "/shop";
            return (
              <Link
                key={f.key}
                href={href}
                className={`shrink-0 whitespace-nowrap border-b pb-0.5 tracking-[0.1em] transition ${
                  isSelected
                    ? "border-[var(--ink-main)] text-[var(--ink-main)]"
                    : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-main)]"
                }`}
              >
                {f.label}
              </Link>
            );
          })}
        </div>
      </div>

      {/* 未設定 .env.local 提示 */}
      {!supabase && (
        <section className="mt-12 border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] px-6 py-16 text-center space-y-3">
          <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
            ENV SETUP REQUIRED
          </div>
          <h2 className="font-editorial text-lg tracking-[0.1em] text-[var(--ink-main)]">
            尚未填入 Supabase 環境變數
          </h2>
          <p className="mx-auto max-w-md text-xs leading-[1.95] text-[var(--ink-muted)]">
            請在專案根目錄建立 .env.local（參考 .env.example）並填入 NEXT_PUBLIC_SUPABASE_URL 與 NEXT_PUBLIC_SUPABASE_ANON_KEY，重新啟動伺服器後即可即時顯示商品。
          </p>
        </section>
      )}

      {/* 資料庫讀取錯誤 */}
      {supabase && loadError && (
        <section className="mt-12 border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-6 py-10 text-center text-xs text-[var(--accent-cny)]">
          無法讀取商品目錄：{loadError}
        </section>
      )}

      {/* 已連線但尚未上架商品 */}
      {supabase && !loadError && products.length === 0 && (
        <section className="mt-12 border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] px-6 py-16 text-center space-y-3">
          <div className="text-[11px] tracking-[0.22em] text-[var(--accent-camel)] uppercase">
            COMING SOON
          </div>
          <h2 className="font-editorial text-lg tracking-[0.1em] text-[var(--ink-main)]">
            此分類目前正在籌備補貨中
          </h2>
          <p className="mx-auto max-w-md text-xs leading-[1.95] text-[var(--ink-muted)]">
            歡迎先逛逛其他在售手作作品，或前往過往作品集許願再開團！
          </p>
        </section>
      )}

      {/* 商品網格（手機兩欄、桌機三欄，極簡兩行資訊） */}
      {supabase && !loadError && products.length > 0 && (
        <section className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 sm:gap-y-12 lg:grid-cols-3">
          {products.map((item) => {
            const cover = item.images[0] ?? null;
            const isSoldOut = item.status === "sold_out" || item.stock === 0;
            const itemCampaign = item.campaign_id ? campaignMap.get(item.campaign_id) ?? null : null;
            return (
              <div key={item.id} className="group flex flex-col">
                <Link href={`/product/${item.slug}`} className="block space-y-3">
                  <div className="relative aspect-square w-full overflow-hidden border border-[var(--line-soft)] bg-[var(--bg-band)]/50">
                    {cover ? (
                      <Image
                        src={cover}
                        alt={item.title}
                        fill
                        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 50vw, 33vw"
                        className={`object-cover gallery-zoom ${isSoldOut ? "opacity-65" : ""}`}
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center px-4 text-center text-[11px] text-[var(--ink-muted)]">
                        尚無實拍圖
                      </div>
                    )}

                    <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1">
                      <span
                        className={`border px-2 py-0.5 text-[10px] tracking-[0.12em] ${
                          item.status === "draft"
                            ? "border-[var(--ink-main)] bg-[var(--ink-main)] font-bold text-[var(--accent-butter)]"
                            : "border-[var(--line-soft)] bg-[var(--bg-canvas)]/92 text-[var(--ink-main)]"
                        }`}
                      >
                        {item.status === "draft"
                          ? "內部測試・草稿"
                          : isSoldOut
                            ? "售罄"
                            : STATUS_LABELS[item.status]}
                      </span>
                      {itemCampaign && (
                        <span className="border border-[var(--ink-main)] bg-[var(--accent-butter)] px-2 py-0.5 text-[10px] tracking-[0.06em] text-[var(--ink-main)]">
                          {itemCampaign.status === "open" ? "檔期可累單" : "檔期已結單"}
                        </span>
                      )}
                      {item.max_qty_per_order && item.max_qty_per_order > 0 && !isSoldOut && (
                        <span className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-2 py-0.5 text-[10px] tracking-[0.06em] text-[var(--accent-cny)]">
                          單筆限購 {item.max_qty_per_order}
                        </span>
                      )}
                    </div>
                    {item.images.length > 1 && (
                      <span className="absolute right-2.5 top-2.5 border border-[var(--line-soft)] bg-[var(--bg-canvas)]/92 px-2 py-0.5 text-[10px] font-bold tracking-[0.06em] text-[var(--ink-main)]">
                        {item.images.length} 張
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 px-0.5">
                    <div className="text-xs text-[var(--ink-muted)]">
                      {getCategoryLabel(item.category)}
                    </div>
                    <h3 className="font-editorial text-sm leading-snug tracking-[0.04em] text-[var(--ink-main)] group-hover:text-[var(--accent-camel)] transition-colors">
                      {item.title}
                    </h3>
                    {item.tags && item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {item.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="border border-[var(--line-soft)] bg-[var(--bg-band)]/70 px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-baseline justify-between gap-1 pt-0.5">
                      <div className="flex flex-wrap items-baseline gap-1.5">
                        {item.original_price && item.original_price > item.price ? (
                          <>
                            <span className="text-xs font-bold tracking-[0.06em] text-[var(--accent-cny)]">
                              NT$ {item.price.toLocaleString("zh-TW")}
                            </span>
                            <span className="text-[11px] text-[var(--ink-muted)] line-through">
                              NT$ {item.original_price.toLocaleString("zh-TW")}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs tracking-[0.08em] text-[var(--ink-main)]">
                            NT$ {item.price.toLocaleString("zh-TW")}
                          </span>
                        )}
                      </div>
                      {!isSoldOut && (
                        <span className="text-[10px] text-[var(--ink-muted)]">
                          庫存 {item.stock}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>

                <ShopQuickAddButton
                  product={item}
                  storePaused={Boolean(storeSettings?.is_paused)}
                  campaign={itemCampaign}
                  allowDraftPreview={previewActive}
                />
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}

export default function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; filter?: string }>;
}) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
      <header className="border-b border-[var(--line-soft)] pb-8 space-y-3">
        <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
          SHOP · ALL SMILING
        </div>
        <h1 className="font-editorial text-2xl tracking-[0.12em] text-[var(--ink-main)] sm:text-3xl">
          所有在售商品
        </h1>
        <p className="max-w-xl text-xs leading-[1.95] text-[var(--ink-muted)]">
          每件作品皆有獨立商品頁與專屬分享連結，可依分類、現貨或預購快速挑選。
        </p>
      </header>

      <Suspense
        fallback={
          <div className="mt-10 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-6">
            <SmilingLoader label="正在擺放工作室作品" />
          </div>
        }
      >
        <ShopCatalog searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
