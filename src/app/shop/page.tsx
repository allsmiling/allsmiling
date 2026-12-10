import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import {
  CATEGORY_LABELS,
  STATUS_LABELS,
  type ProductCategory,
  type ProductRow,
  type StoreSettingsRow,
} from "@/types/shop";
import { getSupabasePublicServerClient } from "@/lib/supabase/server";
import { ShopQuickAddButton } from "@/components/ShopQuickAddButton";
import { SmilingLoader } from "@/components/SmilingLoader";

export const metadata: Metadata = {
  title: "所有商品",
  description: "兜笑了 All Smiling 2027 春聯、手作布藝與原創文創小物線上選購。",
};

const CATEGORIES: Array<{ key: "all" | ProductCategory; label: string }> = [
  { key: "all", label: "全部商品" },
  { key: "cny", label: CATEGORY_LABELS.cny },
  { key: "fabric", label: CATEGORY_LABELS.fabric },
  { key: "goods", label: CATEGORY_LABELS.goods },
];

async function ShopCatalog({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; filter?: string }>;
}) {
  const params = await searchParams;
  const activeCategory = params.category ?? "all";
  const activeFilter = params.filter ?? "all";

  const supabase = getSupabasePublicServerClient();
  let products: ProductRow[] = [];
  let storeSettings: StoreSettingsRow | null = null;
  let loadError: string | null = null;

  if (supabase) {
    let query = supabase
      .from("products")
      .select("*")
      .in("status", ["in_stock", "preorder", "sold_out"])
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

    if (activeCategory === "cny" || activeCategory === "fabric" || activeCategory === "goods") {
      query = query.eq("category", activeCategory);
    }

    if (activeFilter === "in_stock" || activeFilter === "preorder") {
      query = query.eq("status", activeFilter);
    }

    const [productsRes, settingsRes] = await Promise.all([
      query,
      supabase.from("store_settings").select("*").eq("id", 1).maybeSingle(),
    ]);

    if (productsRes.error) {
      loadError = productsRes.error.message;
    } else {
      products = (productsRes.data ?? []) as ProductRow[];
    }

    if (settingsRes.data) {
      storeSettings = settingsRes.data as StoreSettingsRow;
    }
  }

  return (
    <>
      {/* 暫停接單或商店公告橫幅 */}
      {storeSettings?.is_paused && (
        <div className="mt-6 border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-5 py-4 text-xs leading-relaxed text-[var(--accent-cny)]">
          <div className="font-medium tracking-[0.12em]">暫停接單公告</div>
          <p className="mt-1">{storeSettings.pause_message}</p>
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
          {CATEGORIES.map((cat) => {
            const isSelected = activeCategory === cat.key;
            const href = cat.key === "all" ? "/shop" : `/shop?category=${cat.key}`;
            return (
              <Link
                key={cat.key}
                href={href}
                className={`rounded-full border px-4 py-1.5 text-xs tracking-[0.1em] transition ${
                  isSelected
                    ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                    : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)]"
                }`}
              >
                {cat.label}
              </Link>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs">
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
                className={`border-b pb-0.5 tracking-[0.1em] transition ${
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
          <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
            EMPTY CATALOG
          </div>
          <h2 className="font-editorial text-lg tracking-[0.1em] text-[var(--ink-main)]">
            此分類目前尚無上架商品
          </h2>
          <p className="mx-auto max-w-md text-xs leading-[1.95] text-[var(--ink-muted)]">
            請由手機管理後台新增商品並將狀態切換為「現貨」或「預購中」，前台就會立即呈現。
          </p>
        </section>
      )}

      {/* 商品網格（手機兩欄、桌機三欄，極簡兩行資訊） */}
      {supabase && !loadError && products.length > 0 && (
        <section className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 sm:gap-y-12 lg:grid-cols-3">
          {products.map((item) => {
            const cover = item.images[0] ?? null;
            const isSoldOut = item.status === "sold_out" || item.stock === 0;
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

                    <div className="absolute left-2.5 top-2.5 border border-[var(--line-soft)] bg-[var(--bg-canvas)]/92 px-2 py-0.5 text-[10px] tracking-[0.12em] text-[var(--ink-main)]">
                      {isSoldOut ? "售罄" : STATUS_LABELS[item.status]}
                    </div>
                  </div>

                  <div className="space-y-1 px-0.5">
                    <div className="text-[10px] tracking-[0.16em] text-[var(--ink-muted)]">
                      {CATEGORY_LABELS[item.category]}
                    </div>
                    <h3 className="font-editorial text-sm leading-snug tracking-[0.06em] text-[var(--ink-main)] group-hover:text-[var(--accent-camel)] transition-colors">
                      {item.title}
                    </h3>
                    <div className="flex items-baseline justify-between pt-0.5">
                      <span className="text-xs tracking-[0.08em] text-[var(--ink-main)]">
                        NT$ {item.price.toLocaleString("zh-TW")}
                      </span>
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
