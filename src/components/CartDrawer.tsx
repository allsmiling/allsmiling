"use client";

import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/components/CartProvider";
import { IconArrowRight, IconClose } from "@/components/Icons";

export function CartDrawer() {
  const {
    items,
    drawerOpen,
    subtotal,
    shippingConfig,
    closeDrawer,
    triggerSheepCelebration,
    updateQuantity,
    removeItem,
  } = useCart();

  if (!drawerOpen) return null;

  const threshold = shippingConfig.freeShippingThreshold;
  const hasFreePromo = threshold < 999999;
  const remainForFree = Math.max(0, threshold - subtotal);
  const campaignItem = items.find((i) => Boolean(i.campaignId));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDrawer();
      }}
    >
      <aside className="flex h-dvh w-full max-w-md flex-col border-l border-[var(--line-soft)] bg-[var(--bg-canvas)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--line-soft)] px-5 py-3.5">
          <div>
            <div className="text-[11px] tracking-[0.2em] text-[var(--accent-camel)] uppercase">
              SHOPPING BAG
            </div>
            <h2 className="font-editorial text-base tracking-[0.12em] text-[var(--ink-main)]">
              我的購物提籃
            </h2>
          </div>
          <button
            type="button"
            aria-label="關閉提籃"
            onClick={closeDrawer}
            className="inline-flex h-11 w-11 items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
          >
            <IconClose className="h-5 w-5" />
          </button>
        </div>

        {/* 檔期累單或動態免運進度提示 */}
        {campaignItem ? (
          <div className="border-b border-[var(--line-soft)] bg-[var(--accent-butter)]/45 px-5 py-2.5 text-xs text-[var(--ink-main)]">
            <strong>{campaignItem.campaignName ?? "當期檔期"}・累單中</strong>：同手機號碼可持續加單，截單到貨後統一結算運費與免運！
          </div>
        ) : (
          hasFreePromo && (
            <div className="border-b border-[var(--line-soft)] bg-[var(--bg-band)]/60 px-5 py-2.5 text-xs text-[var(--ink-main)]">
              {threshold === 0 ? (
                <span>目前活動：全館不限金額免運</span>
              ) : remainForFree > 0 ? (
                <span>
                  再差 <strong>NT$ {remainForFree.toLocaleString("zh-TW")}</strong> 即可享滿 NT${" "}
                  {threshold.toLocaleString("zh-TW")} 免運
                </span>
              ) : (
                <span>已達滿 NT$ {threshold.toLocaleString("zh-TW")} 免運門檻</span>
              )}
            </div>
          )
        )}

        {/* 商品清單 */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center space-y-4 text-center">
              <p className="text-xs text-[var(--ink-muted)]">提籃目前是空的</p>
              <Link
                href="/shop"
                onClick={closeDrawer}
                className="rounded-full border border-[var(--ink-main)] px-5 py-2 text-xs tracking-[0.14em] text-[var(--ink-main)] hover:bg-[var(--accent-butter)]"
              >
                去逛逛作品
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--line-soft)]/70">
              {items.map((item) => (
                <li
                  key={`${item.productId}::${item.customNote}`}
                  className="flex gap-3.5 py-4"
                >
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden border border-[var(--line-soft)] bg-[var(--bg-surface)]">
                    {item.image ? (
                      <Image
                        src={item.image}
                        alt={item.title}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[10px] text-[var(--ink-muted)]">
                        無圖
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/product/${item.slug}`}
                        onClick={closeDrawer}
                        className="truncate font-editorial text-xs tracking-[0.06em] text-[var(--ink-main)] hover:text-[var(--accent-camel)]"
                      >
                        <span className="mr-1.5 inline-block border border-[var(--line-soft)] bg-[var(--bg-band)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--ink-muted)]">
                          {item.status === "preorder" ? "預購" : "現貨"}
                        </span>
                        {item.title}
                      </Link>
                      <button
                        type="button"
                        onClick={() => removeItem(item.productId, item.customNote)}
                        className="shrink-0 px-2 py-1 text-xs text-[var(--ink-muted)] hover:text-[var(--accent-cny)] cursor-pointer"
                      >
                        移除
                      </button>
                    </div>

                    {item.customNote && (
                      <div className="whitespace-pre-wrap break-words text-xs text-[var(--ink-muted)]">
                        客製備註：{item.customNote}
                      </div>
                    )}

                    {item.maxQtyPerOrder && item.maxQtyPerOrder > 0 && (
                      <div className="text-[11px] font-medium text-[var(--accent-cny)]">
                        單筆限購 {item.maxQtyPerOrder} 個（如需多個請分開下單）
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      {item.customNotePerItem ? (
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          數量：<strong className="text-[var(--ink-main)]">{item.quantity}</strong> 件（
                          <Link
                            href={`/product/${item.slug}`}
                            onClick={closeDrawer}
                            className="underline text-[var(--ink-main)]"
                          >
                            回商品頁改內容
                          </Link>
                          ）
                        </div>
                      ) : (
                        <div className="inline-flex items-center border border-[var(--line-soft)] bg-[var(--bg-surface)] text-xs">
                          <button
                            type="button"
                            aria-label="減少數量"
                            onClick={() =>
                              updateQuantity(item.productId, item.customNote, item.quantity - 1)
                            }
                            className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 text-[var(--ink-main)] hover:bg-[var(--bg-band)] cursor-pointer"
                          >
                            −
                          </button>
                          <span className="min-w-[2.2rem] text-center text-xs font-bold">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label="增加數量"
                            onClick={() =>
                              updateQuantity(item.productId, item.customNote, item.quantity + 1)
                            }
                            disabled={
                              item.quantity >=
                              (item.maxQtyPerOrder && item.maxQtyPerOrder > 0
                                ? Math.min(item.maxStock, item.maxQtyPerOrder)
                                : item.maxStock)
                            }
                            className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 text-[var(--ink-main)] hover:bg-[var(--bg-band)] disabled:opacity-40 cursor-pointer"
                          >
                            ＋
                          </button>
                        </div>
                      )}

                      <span className="text-xs font-medium text-[var(--ink-main)]">
                        NT$ {(item.price * item.quantity).toLocaleString("zh-TW")}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 底部小計與前往結帳（保留 iPhone Safe-Area 留白） */}
        {items.length > 0 && (
          <div className="border-t border-[var(--line-soft)] bg-[var(--bg-surface)] px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-[var(--ink-muted)]">商品小計（不含運費）</span>
              <span className="font-editorial text-lg tracking-[0.06em] text-[var(--ink-main)]">
                NT$ {subtotal.toLocaleString("zh-TW")}
              </span>
            </div>
            <Link
              href="/checkout"
              onClick={() => {
                triggerSheepCelebration();
                closeDrawer();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] py-3 text-xs tracking-[0.18em] text-[var(--bg-canvas)] transition hover:opacity-90"
            >
              <span>前往填寫取貨資料</span>
              <IconArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
      </aside>
    </div>
  );
}
