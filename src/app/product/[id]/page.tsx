import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { BRAND } from "@/lib/constants";
import { getSupabasePublicServerClient } from "@/lib/supabase/server";
import {
  CAMPAIGN_STATUS_LABELS,
  getCategoryLabel,
  STATUS_LABELS,
  type CampaignRow,
  type ProductRow,
  type StoreSettingsRow,
} from "@/types/shop";
import { IconArrowRight } from "@/components/Icons";
import { CopyShareButton } from "@/components/CopyShareButton";
import { AddToBagControl } from "@/components/AddToBagControl";
import { SmilingLoader } from "@/components/SmilingLoader";

type PageProps = {
  params: Promise<{ id: string }>;
};

async function fetchProductBySlug(slug: string): Promise<ProductRow | null> {
  const supabase = getSupabasePublicServerClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("products")
    .select("*")
    .eq("slug", slug)
    .in("status", ["in_stock", "preorder", "sold_out", "archive"])
    .maybeSingle();

  return (data as ProductRow | null) ?? null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const product = await fetchProductBySlug(id);

  if (!product) {
    return {
      title: `商品詳情（${id}）`,
      description: `${BRAND.nameZh} ${BRAND.nameEn} 單一商品獨立分享頁。`,
    };
  }

  return {
    title: product.title,
    description: product.subtitle || product.description || BRAND.tagline,
    openGraph: {
      title: `${product.title}｜${BRAND.nameZh} ${BRAND.nameEn}`,
      description: product.subtitle || product.description || BRAND.tagline,
      images: product.images[0] ? [{ url: product.images[0] }] : undefined,
    },
  };
}

function formatPreorderClose(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function fetchStoreSettings(): Promise<StoreSettingsRow | null> {
  const supabase = getSupabasePublicServerClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("store_settings")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  return (data as StoreSettingsRow | null) ?? null;
}

async function ProductDetailContent({ params }: PageProps) {
  const { id } = await params;
  const [product, storeSettings] = await Promise.all([
    fetchProductBySlug(id),
    fetchStoreSettings(),
  ]);

  let productCampaign: CampaignRow | null = null;
  if (product?.campaign_id) {
    const supabase = getSupabasePublicServerClient();
    if (supabase) {
      const { data } = await supabase
        .from("campaigns")
        .select("*")
        .eq("id", product.campaign_id)
        .maybeSingle();
      productCampaign = (data as CampaignRow | null) ?? null;
    }
  }

  if (!product) {
    return (
      <div className="border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] px-6 py-16 text-center space-y-4">
        <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
          PRODUCT NOT FOUND
        </div>
        <h1 className="font-editorial text-xl tracking-[0.1em] text-[var(--ink-main)]">
          找不到此商品（{id}）
        </h1>
        <p className="mx-auto max-w-md text-xs leading-[1.95] text-[var(--ink-muted)]">
          此商品可能尚未公開上架或已下架；請返回商品列表瀏覽目前在售作品。
        </p>
        <div className="pt-2">
          <Link
            href="/shop"
            className="inline-flex items-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-6 py-2.5 text-xs tracking-[0.14em] text-[var(--ink-main)] transition hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)]"
          >
            <span>返回所有商品</span>
            <IconArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  const isSoldOut = product.status === "sold_out" || product.stock === 0;
  const isStorePaused = Boolean(storeSettings?.is_paused);

  return (
    <>
      {isStorePaused && (
        <div className="mb-6 border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-5 py-4 text-xs leading-relaxed text-[var(--accent-cny)]">
          <div className="font-bold tracking-[0.1em]">暫停接單公告</div>
          <p className="mt-1">{storeSettings?.pause_message}</p>
        </div>
      )}

      <nav aria-label="麵包屑" className="mb-8 text-xs tracking-[0.1em] text-[var(--ink-muted)]">
        <Link href="/shop" className="hover:text-[var(--ink-main)]">
          所有商品
        </Link>
        <span className="mx-2">/</span>
        <span className="text-[var(--ink-main)]">{product.title}</span>
      </nav>

      <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
        {/* 左側：多圖畫廊區 */}
        <div className="md:col-span-6 space-y-4">
          {product.images.length > 0 ? (
            <>
              <div className="relative aspect-square w-full overflow-hidden border border-[var(--line-soft)] bg-[var(--bg-band)]/50">
                <Image
                  src={product.images[0]}
                  alt={product.title}
                  fill
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="object-cover"
                  priority
                />
              </div>
              {product.images.length > 1 && (
                <div className="grid grid-cols-3 gap-3">
                  {product.images.slice(1).map((imgUrl, idx) => (
                    <div
                      key={imgUrl}
                      className="relative aspect-square overflow-hidden border border-[var(--line-soft)] bg-[var(--bg-band)]/50"
                    >
                      <Image
                        src={imgUrl}
                        alt={`${product.title} 細節圖 ${idx + 2}`}
                        fill
                        sizes="(max-width: 768px) 33vw, 180px"
                        className="object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex aspect-square items-center justify-center border border-[var(--line-soft)] bg-[var(--bg-band)]/60 p-8 text-center text-xs text-[var(--ink-muted)]">
              尚無商品實拍圖
            </div>
          )}
        </div>

        {/* 右側：商品資訊、預購期、保養方式與分享按鈕 */}
        <div className="md:col-span-6 space-y-6">
          <div className="space-y-2.5 border-b border-[var(--line-soft)] pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--accent-camel)]">
              <span>{getCategoryLabel(product.category)}</span>
              <span>·</span>
              <span>{isSoldOut ? "售罄" : STATUS_LABELS[product.status]}</span>
            </div>
            <h1 className="font-editorial text-2xl tracking-[0.06em] text-[var(--ink-main)]">
              {product.title}
            </h1>
            {product.tags && product.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {product.tags.map((tag) => (
                  <span
                    key={tag}
                    className="border border-[var(--line-soft)] bg-[var(--bg-band)]/70 px-2 py-0.5 text-xs text-[var(--ink-muted)]"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
            {product.subtitle && (
              <p className="text-xs text-[var(--ink-muted)]">{product.subtitle}</p>
            )}
            <div className="flex flex-wrap items-baseline gap-2.5 pt-2">
              {product.original_price && product.original_price > product.price ? (
                <>
                  <span className="font-editorial text-2xl font-bold tracking-[0.06em] text-[var(--accent-cny)]">
                    NT$ {product.price.toLocaleString("zh-TW")}
                  </span>
                  <span className="text-sm text-[var(--ink-muted)] line-through">
                    定價 NT$ {product.original_price.toLocaleString("zh-TW")}
                  </span>
                </>
              ) : (
                <span className="font-editorial text-xl tracking-[0.06em] text-[var(--ink-main)]">
                  NT$ {product.price.toLocaleString("zh-TW")}
                </span>
              )}
            </div>
          </div>

          {product.description && (
            <p className="whitespace-pre-line text-xs leading-[2] text-[var(--ink-main)]/90">
              {product.description}
            </p>
          )}

          <dl className="space-y-3 text-xs leading-relaxed">
            <div className="flex justify-between border-b border-[var(--line-soft)]/70 pb-2.5">
              <dt className="text-[var(--ink-muted)]">目前庫存</dt>
              <dd className="text-[var(--ink-main)]">
                {isSoldOut ? "已售罄" : `剩餘 ${product.stock} 件`}
              </dd>
            </div>
            {product.max_qty_per_order && product.max_qty_per_order > 0 && (
              <div className="flex justify-between gap-4 border-b border-[var(--line-soft)]/70 pb-2.5">
                <dt className="shrink-0 text-[var(--ink-muted)]">購買限制</dt>
                <dd className="text-right font-medium text-[var(--accent-cny)]">
                  每筆限購 {product.max_qty_per_order} 個（如需多個請分開下單）
                </dd>
              </div>
            )}
            {product.estimated_ship_window && (
              <div className="flex justify-between border-b border-[var(--line-soft)]/70 pb-2.5">
                <dt className="text-[var(--ink-muted)]">預計出貨</dt>
                <dd className="text-[var(--ink-main)]">{product.estimated_ship_window}</dd>
              </div>
            )}
            {product.care_note && (
              <div className="flex justify-between gap-4 border-b border-[var(--line-soft)]/70 pb-2.5">
                <dt className="shrink-0 text-[var(--ink-muted)]">保養方式</dt>
                <dd className="text-right text-[var(--ink-main)]">{product.care_note}</dd>
              </div>
            )}
            <div className="flex justify-between border-b border-[var(--line-soft)]/70 pb-2.5">
              <dt className="text-[var(--ink-muted)]">發票說明</dt>
              <dd className="text-[var(--ink-main)]">隨貨附手寫二聯／三聯發票</dd>
            </div>
            <div className="flex justify-between border-b border-[var(--line-soft)]/70 pb-2.5">
              <dt className="text-[var(--ink-muted)]">取貨方式</dt>
              <dd className="text-[var(--ink-main)]">7-11 賣貨便／全家好賣+／郵寄</dd>
            </div>
          </dl>

          {productCampaign && (
            <div className="border border-[var(--ink-main)] bg-[var(--accent-butter)]/45 p-4 text-xs leading-relaxed text-[var(--ink-main)] space-y-1">
              <div className="font-bold">
                {productCampaign.name}・{CAMPAIGN_STATUS_LABELS[productCampaign.status]}
              </div>
              {productCampaign.notice && <div>{productCampaign.notice}</div>}
              {(productCampaign.cutoff_note || productCampaign.ship_note) && (
                <div className="text-[var(--ink-muted)]">
                  {[productCampaign.cutoff_note, productCampaign.ship_note]
                    .filter(Boolean)
                    .join(" ｜ ")}
                </div>
              )}
            </div>
          )}

          {product.status === "preorder" && (
            <div className="border border-[var(--accent-camel)] bg-[var(--bg-band)]/75 p-4 text-xs leading-relaxed text-[var(--ink-main)] space-y-1">
              <div className="font-bold tracking-[0.08em] text-[var(--accent-camel)]">
                預購商品出貨提醒
              </div>
              {product.preorder_close_at && (
                <div>預購結單時間：{formatPreorderClose(product.preorder_close_at)}</div>
              )}
              {product.estimated_ship_window && (
                <div>預計出貨區間：{product.estimated_ship_window}</div>
              )}
              <div className="text-[var(--ink-muted)]">
                若與現貨商品同筆下單，預設待預購到齊後一併寄出；如需先寄現貨請於 LINE@ 告知拆單（運費另計）。
              </div>
            </div>
          )}

          <AddToBagControl
            product={product}
            storePaused={isStorePaused}
            campaign={productCampaign}
          />

          <div className="pt-2 flex flex-wrap gap-3">
            <CopyShareButton slug={product.slug} />
            <Link
              href="/shop"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--line-soft)] px-5 py-2.5 text-xs tracking-[0.12em] text-[var(--ink-muted)] transition hover:border-[var(--ink-main)] hover:text-[var(--ink-main)]"
            >
              <span>繼續逛逛</span>
              <IconArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

export default function ProductDetailPage({ params }: PageProps) {
  return (
    <div className="mx-auto max-w-5xl px-5 py-12 sm:px-8 sm:py-16">
      <Suspense
        fallback={
          <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)] px-6">
            <SmilingLoader label="正在翻開作品小卡" />
          </div>
        }
      >
        <ProductDetailContent params={params} />
      </Suspense>
    </div>
  );
}
