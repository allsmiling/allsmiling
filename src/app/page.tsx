import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { BRAND } from "@/lib/constants";
import { IconArrowRight, IconBag, IconChat, IconPackage } from "@/components/Icons";
import { getSupabasePublicServerClient } from "@/lib/supabase/server";
import { getCategoryLabel, STATUS_LABELS, type ProductRow } from "@/types/shop";

async function FeaturedProductsRow() {
  const supabase = getSupabasePublicServerClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("products")
    .select("*")
    .eq("is_featured", true)
    .in("status", ["in_stock", "preorder"])
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(4);

  const items = (data ?? []) as ProductRow[];
  if (items.length === 0) return null;

  return (
    <div className="mb-12 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
      {items.map((item) => (
        <Link key={item.id} href={`/product/${item.slug}`} className="group block space-y-2.5">
          <div className="relative aspect-square w-full overflow-hidden border border-[var(--line-soft)] bg-[var(--bg-band)]/50">
            {item.images[0] ? (
              <Image
                src={item.images[0]}
                alt={item.title}
                fill
                sizes="(max-width: 640px) 50vw, 25vw"
                className="object-cover gallery-zoom"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-[11px] text-[var(--ink-muted)]">
                主打作品
              </div>
            )}
            <span className="absolute left-2 top-2 border border-[var(--line-soft)] bg-[var(--bg-canvas)]/92 px-2 py-0.5 text-[10px] tracking-[0.1em] text-[var(--ink-main)]">
              {STATUS_LABELS[item.status]}
            </span>
          </div>
          <div className="space-y-0.5">
            <div className="text-xs text-[var(--ink-muted)]">
              {getCategoryLabel(item.category)}
            </div>
            <h3 className="font-editorial text-sm tracking-[0.06em] text-[var(--ink-main)] group-hover:text-[var(--accent-camel)] transition-colors">
              {item.title}
            </h3>
            <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
              {item.original_price && item.original_price > item.price ? (
                <>
                  <span className="font-bold text-[var(--accent-cny)]">
                    NT$ {item.price.toLocaleString("zh-TW")}
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)] line-through">
                    NT$ {item.original_price.toLocaleString("zh-TW")}
                  </span>
                </>
              ) : (
                <span className="text-[var(--ink-main)]">
                  NT$ {item.price.toLocaleString("zh-TW")}
                </span>
              )}
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

const ORDER_STEPS = [
  {
    no: "01",
    title: "挑選喜歡的作品",
    desc: "在商品頁選好 2027 春聯斗方或手作布藝，放進提籃確認張數與金額。",
    icon: IconBag,
  },
  {
    no: "02",
    title: "選取貨方式送出",
    desc: "7-11 賣貨便與全家好賣+免填地址；郵寄才填台灣地址並選付款方式。",
    icon: IconPackage,
  },
  {
    no: "03",
    title: "回報 LINE@ 完成對單",
    desc: `送出後複製訂單資訊傳至官方 LINE@（${BRAND.lineAtId}），保留庫存 ${BRAND.holdHours} 小時。`,
    icon: IconChat,
  },
];

export default function HomePage() {
  return (
    <div className="relative overflow-x-clip">
      {/* 側邊直書品牌印記 */}
      <aside
        aria-hidden="true"
        className="pointer-events-none fixed right-4 top-28 hidden xl:block writing-vertical text-[10px] tracking-[0.26em] text-[var(--ink-muted)]/70 uppercase"
      >
        {BRAND.verticalMark}
      </aside>

      {/* Hero Section：手機 Logo 在上、桌機左文右圖非對稱構圖 */}
      <section className="mx-auto max-w-6xl px-5 pt-8 pb-16 sm:px-8 sm:pt-20 sm:pb-28">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="order-2 lg:order-1 lg:col-span-7 space-y-6 sm:space-y-7">
            <div className="inline-flex items-center gap-3 text-[11px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
              <span>01 / SEASONAL STUDIO</span>
              <span className="h-[1px] w-10 bg-[var(--line-soft)]" />
              <span>2027 CNY</span>
            </div>

            <h1 className="font-editorial text-3xl leading-[1.6] tracking-[0.08em] text-[var(--ink-main)] sm:text-4xl lg:text-[42px]">
              把畫畫的快樂與手作溫度，
              <br />
              寄到你手上的日常。
            </h1>

            <p className="max-w-xl text-sm leading-[2.05] text-[var(--ink-muted)]">
              「{BRAND.heroQuote}」
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                href="/shop"
                className="inline-flex items-center gap-3 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-7 py-3 text-xs tracking-[0.16em] text-[var(--ink-main)] transition hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)]"
              >
                <span>瀏覽所有商品</span>
                <IconArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/archive"
                className="inline-flex items-center gap-2 rounded-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-6 py-3 text-xs tracking-[0.16em] text-[var(--ink-main)] transition hover:border-[var(--ink-main)]"
              >
                <span>過往作品集</span>
              </Link>
            </div>
          </div>

          <div className="order-1 lg:order-2 lg:col-span-5 flex justify-center lg:justify-end">
            <div className="relative w-full max-w-[300px] sm:max-w-[360px]">
              <div className="rounded-t-[180px] border border-[var(--line-soft)] bg-[var(--bg-surface)] p-5 shadow-[0_12px_36px_rgba(47,37,29,0.05)]">
                <div className="overflow-hidden rounded-t-[160px] bg-[var(--accent-sun)] px-3 pt-12 pb-3">
                  <div className="relative aspect-square w-full">
                    <Image
                      src="/images/logo.jpg"
                      alt={`${BRAND.nameZh} 官方插畫主視覺`}
                      fill
                      sizes="(max-width: 1024px) 320px, 310px"
                      className="object-contain"
                      priority
                    />
                  </div>
                </div>
                <div className="pt-4 pb-1 text-center">
                  <div className="font-editorial text-sm tracking-[0.18em] text-[var(--ink-main)]">
                    {BRAND.nameZh} {BRAND.nameEn}
                  </div>
                  <div className="mt-1 text-[10px] tracking-[0.22em] text-[var(--ink-muted)] uppercase">
                    Original Illustration &amp; Handmade
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 02 / 圖像三步驟購物流程 */}
      <section className="border-y border-[var(--line-soft)] bg-[var(--bg-band)]/55 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="mb-12 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
                02 / HOW TO ORDER
              </div>
              <h2 className="mt-2 font-editorial text-2xl tracking-[0.1em] text-[var(--ink-main)]">
                三步驟輕鬆下單
              </h2>
            </div>
            <Link
              href="/guide"
              className="inline-flex items-center gap-2 border-b border-[var(--line-soft)] pb-1 text-xs tracking-[0.12em] text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)] transition-colors"
            >
              <span>閱讀完整購物須知與併單規則</span>
              <IconArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {ORDER_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.no}
                  className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-7 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-editorial text-xs tracking-[0.2em] text-[var(--accent-camel)]">
                      STEP {step.no}
                    </span>
                    <Icon className="h-5 w-5 text-[var(--ink-main)]" />
                  </div>
                  <h3 className="font-editorial text-base tracking-[0.08em] text-[var(--ink-main)]">
                    {step.title}
                  </h3>
                  <p className="text-xs leading-[1.95] text-[var(--ink-muted)]">
                    {step.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 03 / 季節主打與商店分類入口 */}
      <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
        <div className="mb-12 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
              03 / COLLECTIONS
            </div>
            <h2 className="mt-2 font-editorial text-2xl tracking-[0.1em] text-[var(--ink-main)]">
              本季主打與日常選物
            </h2>
          </div>
          <Link
            href="/shop"
            className="inline-flex items-center gap-2 text-xs tracking-[0.14em] text-[var(--ink-main)] hover:text-[var(--accent-camel)] transition-colors"
          >
            <span>前往所有商品</span>
            <IconArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <Suspense fallback={null}>
          <FeaturedProductsRow />
        </Suspense>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[
            {
              code: "CNY 2027",
              title: "2027 手繪・印製春聯",
              desc: "1:1 斗方春聯與過年紅包袋，現貨與限量客製同步開放。",
              href: "/shop?category=%E6%98%A5%E8%81%AF%E3%83%BB%E7%B4%85%E5%8C%85",
              accent: "var(--accent-cny)",
            },
            {
              code: "HANDMADE",
              title: "手作布藝日常",
              desc: "平安符袋、圍兜、手帕夾與小袋，一針一線帶著生活溫度。",
              href: "/shop?category=%E5%9C%8D%E5%85%9C%E3%83%BB%E6%89%8B%E5%B8%95",
              accent: "var(--accent-camel)",
            },
            {
              code: "ARCHIVE",
              title: "過往作品集・許願再開團",
              desc: "收藏歷年季節創作與絕版款式，點選許願讓喜歡的作品回歸。",
              href: "/archive",
              accent: "var(--ink-muted)",
            },
          ].map((col) => (
            <Link
              key={col.code}
              href={col.href}
              className="group flex flex-col justify-between border border-[var(--line-soft)] bg-[var(--bg-surface)] p-7 transition hover:border-[var(--ink-main)]"
            >
              <div className="space-y-3">
                <div
                  className="text-[10px] tracking-[0.24em] uppercase"
                  style={{ color: col.accent }}
                >
                  {col.code}
                </div>
                <h3 className="font-editorial text-lg tracking-[0.08em] text-[var(--ink-main)]">
                  {col.title}
                </h3>
                <p className="text-xs leading-[1.95] text-[var(--ink-muted)]">
                  {col.desc}
                </p>
              </div>
              <div className="mt-8 inline-flex items-center gap-2 text-xs tracking-[0.14em] text-[var(--ink-main)] group-hover:text-[var(--accent-camel)] transition-colors">
                <span>探索系列</span>
                <IconArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 04 / 品牌故事收合引言 */}
      <section className="mx-auto max-w-4xl px-5 pb-10 sm:px-8">
        <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)] px-7 py-10 sm:px-12 sm:py-14 text-center space-y-6">
          <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
            04 / ABOUT ALL SMILING
          </div>
          <p className="font-editorial text-lg leading-[2.05] tracking-[0.08em] text-[var(--ink-main)] sm:text-xl">
            從阿姨送的第一台縫紉機、花一整天車出的第一個圍兜開始，
            <br className="hidden sm:inline" />
            「粒沙」以積沙成塔的心意，成為把快樂寄到你手上的那個人。
          </p>
          <div className="pt-2">
            <Link
              href="/about"
              className="inline-flex items-center gap-2 border-b border-[var(--ink-main)] pb-1 text-xs tracking-[0.16em] text-[var(--ink-main)] hover:text-[var(--accent-camel)] hover:border-[var(--accent-camel)] transition-colors"
            >
              <span>閱讀完整品牌故事</span>
              <IconArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
