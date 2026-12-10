import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { IconHeart } from "@/components/Icons";
import { ArchiveWishButton } from "@/components/ArchiveWishButton";
import { SmilingLoader } from "@/components/SmilingLoader";
import { getSupabasePublicServerClient } from "@/lib/supabase/server";
import { CATEGORY_LABELS, type ProductRow } from "@/types/shop";

export const metadata: Metadata = {
  title: "過往作品集",
  description: "兜笑了 All Smiling 歷年春聯與手作布藝作品集，歡迎許願再開團。",
};

async function ArchiveGallery() {
  const supabase = getSupabasePublicServerClient();
  let items: ProductRow[] = [];

  if (supabase) {
    const { data } = await supabase
      .from("products")
      .select("*")
      .eq("status", "archive")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false });

    items = (data ?? []) as ProductRow[];
  }

  if (items.length === 0) {
    return (
      <section className="mt-12 border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] px-6 py-16 text-center space-y-4">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line-soft)] text-[var(--accent-camel)]">
          <IconHeart className="h-4 w-4" />
        </div>
        <h2 className="font-editorial text-lg tracking-[0.1em] text-[var(--ink-main)]">
          藝廊畫冊已就緒
        </h2>
        <p className="mx-auto max-w-md text-xs leading-[1.95] text-[var(--ink-muted)]">
          在手機後台將商品狀態切為「作品集（archive）」時，作品會自動移入這裡陳列，換季無須修改程式碼。
        </p>
        <div className="pt-2">
          <Link
            href="/shop"
            className="inline-block border-b border-[var(--ink-main)] pb-1 text-xs tracking-[0.14em] text-[var(--ink-main)] hover:text-[var(--accent-camel)]"
          >
            先逛逛本季在售商品
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 sm:gap-y-12 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.id} className="group flex flex-col">
          <Link href={`/product/${item.slug}`} className="block space-y-2.5">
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
                  作品集
                </div>
              )}
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] tracking-[0.16em] text-[var(--ink-muted)]">
                {CATEGORY_LABELS[item.category]}
              </div>
              <h3 className="font-editorial text-sm tracking-[0.06em] text-[var(--ink-main)]">
                {item.title}
              </h3>
            </div>
          </Link>
          <ArchiveWishButton productId={item.id} initialCount={item.wish_count} />
        </div>
      ))}
    </section>
  );
}

export default function ArchivePage() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
      <header className="border-b border-[var(--line-soft)] pb-8 space-y-3">
        <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
          ARCHIVE · GALLERY
        </div>
        <h1 className="font-editorial text-2xl tracking-[0.12em] text-[var(--ink-main)] sm:text-3xl">
          過往作品集・許願再開團
        </h1>
        <p className="max-w-xl text-xs leading-[1.95] text-[var(--ink-muted)]">
          每檔季節創作售罄或結單後，會自動移入這裡成為品牌畫冊。若看到喜歡的作品，可以點選許願讓粒沙評估再開團。
        </p>
      </header>

      <Suspense
        fallback={
          <div className="mt-10 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-6">
            <SmilingLoader label="正在打開過往作品畫冊" />
          </div>
        }
      >
        <ArchiveGallery />
      </Suspense>
    </div>
  );
}
