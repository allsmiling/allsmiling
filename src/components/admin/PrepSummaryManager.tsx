"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getCategoryLabel,
  ORDER_STATUS_LABELS,
  SHIPPING_METHOD_LABELS,
  type OrderRow,
  type ProductRow,
} from "@/types/shop";
import { SmilingLoader } from "@/components/SmilingLoader";

interface PrepSummaryManagerProps {
  supabase: SupabaseClient;
  products: ProductRow[];
  showToast: (msg: string) => void;
}

type ScopeFilter = "active_batch" | "all_history" | "shipped_done";

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

export function PrepSummaryManager({
  supabase,
  products,
  showToast,
}: PrepSummaryManagerProps) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState<ScopeFilter>("active_batch");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedProductTitles, setSelectedProductTitles] = useState<string[]>([]);
  const [onlyMultiBuyers, setOnlyMultiBuyers] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");

  const loadAllOrders = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .not("status", "in", "(cancelled,expired)")
      .order("created_at", { ascending: false });

    if (error) {
      showToast(`讀取備料總覽失敗：${error.message}`);
    } else {
      setOrders((data ?? []) as OrderRow[]);
    }
    setLoading(false);
  }, [supabase, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAllOrders();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAllOrders]);

  const productById = useMemo(() => {
    const map = new Map<string, ProductRow>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  // 1. 依時間／狀態範圍篩選訂單
  const scopedOrders = useMemo(() => {
    return orders.filter((o) => {
      if (scope === "active_batch") {
        return (
          o.status === "pending_confirm" ||
          o.status === "confirmed" ||
          o.status === "in_production"
        );
      }
      if (scope === "shipped_done") {
        return o.status === "shipped" || o.status === "completed";
      }
      return true;
    });
  }, [orders, scope]);

  // 2. 計算包材備料統計：依「商品種類（分類）」與「單一商品」加總件數
  const { categoryTotals, productTotals } = useMemo(() => {
    const catMap = new Map<string, { label: string; qty: number; orderIds: Set<string> }>();
    const prodMap = new Map<
      string,
      { title: string; categoryLabel: string; qty: number; orderIds: Set<string> }
    >();

    for (const order of scopedOrders) {
      for (const item of order.order_items ?? []) {
        const prod = item.product_id ? productById.get(item.product_id) : undefined;
        const catLabel = prod ? getCategoryLabel(prod.category) : "未分類／已刪除商品";

        const curCat = catMap.get(catLabel) ?? {
          label: catLabel,
          qty: 0,
          orderIds: new Set<string>(),
        };
        curCat.qty += item.quantity;
        curCat.orderIds.add(order.id);
        catMap.set(catLabel, curCat);

        const curProd = prodMap.get(item.product_title) ?? {
          title: item.product_title,
          categoryLabel: catLabel,
          qty: 0,
          orderIds: new Set<string>(),
        };
        curProd.qty += item.quantity;
        curProd.orderIds.add(order.id);
        prodMap.set(item.product_title, curProd);
      }
    }

    return {
      categoryTotals: Array.from(catMap.values()).sort((a, b) => b.qty - a.qty),
      productTotals: Array.from(prodMap.values()).sort((a, b) => b.qty - a.qty),
    };
  }, [scopedOrders, productById]);

  // 3. 依「訂購人（手機歸戶）」整理，標出多筆購買者並套用分類／商品／關鍵字篩選
  const customerGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        phone: string;
        name: string;
        lineName: string;
        orders: OrderRow[];
        totalAmount: number;
        totalItems: number;
        categories: Set<string>;
        productTitles: Set<string>;
      }
    >();

    for (const order of scopedOrders) {
      const key = order.customer_phone || order.customer_name;
      const existing = map.get(key) ?? {
        phone: order.customer_phone,
        name: order.customer_name,
        lineName: order.customer_line_name,
        orders: [],
        totalAmount: 0,
        totalItems: 0,
        categories: new Set<string>(),
        productTitles: new Set<string>(),
      };

      existing.orders.push(order);
      existing.totalAmount += order.total_amount;
      if (!existing.lineName && order.customer_line_name) {
        existing.lineName = order.customer_line_name;
      }

      for (const item of order.order_items ?? []) {
        existing.totalItems += item.quantity;
        existing.productTitles.add(item.product_title);
        const prod = item.product_id ? productById.get(item.product_id) : undefined;
        existing.categories.add(prod ? getCategoryLabel(prod.category) : "未分類／已刪除商品");
      }

      map.set(key, existing);
    }

    const q = customerQuery.trim().toLowerCase();

    return Array.from(map.values())
      .filter((group) => {
        if (onlyMultiBuyers && group.orders.length < 2) return false;

        if (selectedCategories.length > 0) {
          const hit = selectedCategories.some((c) => group.categories.has(c));
          if (!hit) return false;
        }

        if (selectedProductTitles.length > 0) {
          const hit = selectedProductTitles.some((t) => group.productTitles.has(t));
          if (!hit) return false;
        }

        if (q) {
          const matchCustomer =
            group.name.toLowerCase().includes(q) ||
            group.phone.includes(q) ||
            group.lineName.toLowerCase().includes(q) ||
            group.orders.some((o) => o.order_no.toLowerCase().includes(q)) ||
            Array.from(group.productTitles).some((t) => t.toLowerCase().includes(q));
          if (!matchCustomer) return false;
        }

        return true;
      })
      .sort((a, b) => b.orders.length - a.orders.length || b.totalAmount - a.totalAmount);
  }, [
    scopedOrders,
    productById,
    onlyMultiBuyers,
    selectedCategories,
    selectedProductTitles,
    customerQuery,
  ]);

  function toggleCategory(catLabel: string) {
    setSelectedCategories((prev) =>
      prev.includes(catLabel) ? prev.filter((x) => x !== catLabel) : [...prev, catLabel]
    );
  }

  function toggleProductTitle(title: string) {
    setSelectedProductTitles((prev) =>
      prev.includes(title) ? prev.filter((x) => x !== title) : [...prev, title]
    );
  }

  async function copyCustomerHistory(group: (typeof customerGroups)[number]) {
    const lines: string[] = [
      `哈囉 ${group.name} 您好，這邊幫您整理您在兜笑了的購買紀錄（共 ${group.orders.length} 筆）：`,
    ];
    for (const o of group.orders) {
      const itemsStr = (o.order_items ?? [])
        .map((i) => `${i.product_title} × ${i.quantity}`)
        .join("、");
      lines.push(
        `・${formatShortDate(o.created_at)}｜${o.order_no}（${ORDER_STATUS_LABELS[o.status]}）：${itemsStr}`
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showToast(`已複製 ${group.name} 的歷史購買紀錄，可直接貼到 LINE 提醒客人`);
    } catch {
      showToast("複製失敗，請確認剪貼簿權限");
    }
  }

  if (loading) {
    return (
      <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)]">
        <SmilingLoader label="正在統計備料與購買總覽" compact />
      </div>
    );
  }

  return (
    <div className="no-print space-y-6">
      {/* 1. 範圍切換（本批備料 vs 查全部過往歷史） */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {[
            { key: "active_batch" as const, label: "本批待出貨（備料用）" },
            { key: "all_history" as const, label: "全部歷史訂單（查舊客）" },
            { key: "shipped_done" as const, label: "已出貨／已完成" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setScope(tab.key)}
              className={`border px-3.5 py-1.5 cursor-pointer transition ${
                scope === tab.key
                  ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                  : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-main)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadAllOrders()}
          className="border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
        >
          重新整理
        </button>
      </div>

      {/* 2. 包材備料統計卡（點分類或勾選商品即可篩選下方買家） */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 依商品種類（包材尺寸準備用） */}
        <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-2">
            <h3 className="text-sm font-bold text-[var(--ink-main)]">
              各種類件數統計（準備包材用）
            </h3>
            {selectedCategories.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedCategories([])}
                className="text-xs text-[var(--accent-camel)] underline cursor-pointer"
              >
                清除分類篩選
              </button>
            )}
          </div>
          {categoryTotals.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">此範圍目前沒有訂單品項。</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {categoryTotals.map((cat) => {
                const active = selectedCategories.includes(cat.label);
                return (
                  <button
                    key={cat.label}
                    type="button"
                    onClick={() => toggleCategory(cat.label)}
                    className={`border px-3 py-2 text-left text-xs transition cursor-pointer ${
                      active
                        ? "border-[var(--ink-main)] bg-[var(--accent-butter)] text-[var(--ink-main)]"
                        : "border-[var(--line-soft)] bg-[var(--bg-canvas)] text-[var(--ink-main)] hover:border-[var(--ink-main)]"
                    }`}
                  >
                    <div className="font-bold">{cat.label}</div>
                    <div className="text-[var(--ink-muted)]">
                      共 {cat.qty} 件（{cat.orderIds.size} 筆單）
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 依單一商品統計（可勾選只看買了哪些款式的人） */}
        <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-2">
            <h3 className="text-sm font-bold text-[var(--ink-main)]">
              各款式總件數（勾選篩選買家）
            </h3>
            {selectedProductTitles.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedProductTitles([])}
                className="text-xs text-[var(--accent-camel)] underline cursor-pointer"
              >
                清除款式勾選
              </button>
            )}
          </div>
          {productTotals.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">此範圍目前沒有商品。</p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-[var(--line-soft)]/70">
              {productTotals.map((prod) => {
                const checked = selectedProductTitles.includes(prod.title);
                return (
                  <label
                    key={prod.title}
                    className="flex items-center justify-between gap-2 py-2 text-xs cursor-pointer hover:bg-[var(--bg-canvas)] px-1"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleProductTitle(prod.title)}
                        className="h-4 w-4 shrink-0"
                      />
                      <span className="truncate font-bold text-[var(--ink-main)]">
                        {prod.title}
                      </span>
                      <span className="shrink-0 border border-[var(--line-soft)] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)]">
                        {prod.categoryLabel}
                      </span>
                    </span>
                    <span className="shrink-0 font-bold text-[var(--ink-main)]">
                      {prod.qty} 件（{prod.orderIds.size} 單）
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 3. 購買者總覽（一次看全部的人分別買了什麼 ＋ 查失憶客人 ＋ 篩選多筆買家） */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            value={customerQuery}
            onChange={(e) => setCustomerQuery(e.target.value)}
            placeholder="輸入姓名、手機、LINE 名稱或商品名稱幫客人查過往訂單..."
            className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent-camel)]"
          />
          <label className="inline-flex items-center gap-2 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={onlyMultiBuyers}
              onChange={(e) => setOnlyMultiBuyers(e.target.checked)}
              className="h-4 w-4"
            />
            <span>只看購買多筆的客人</span>
          </label>
        </div>

        <div className="text-xs text-[var(--ink-muted)]">
          共篩選出 <strong className="text-[var(--ink-main)]">{customerGroups.length}</strong> 位購買者
        </div>

        {customerGroups.length === 0 ? (
          <div className="border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] py-10 text-center text-xs text-[var(--ink-muted)]">
            沒有符合目前篩選條件的購買紀錄。
          </div>
        ) : (
          <div className="space-y-3">
            {customerGroups.map((group) => (
              <article
                key={`${group.phone}-${group.name}`}
                className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-soft)] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-[var(--ink-main)]">
                      {group.name}
                    </span>
                    <span className="text-xs text-[var(--ink-muted)]">{group.phone}</span>
                    {group.lineName && (
                      <span className="text-xs text-[var(--ink-muted)]">
                        （LINE：{group.lineName}）
                      </span>
                    )}
                    {group.orders.length >= 2 && (
                      <span className="border border-[var(--ink-main)] bg-[var(--accent-butter)] px-2 py-0.5 text-xs font-bold text-[var(--ink-main)]">
                        共 {group.orders.length} 筆訂單
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--ink-main)]">
                      累計 {group.totalItems} 件・NT$ {group.totalAmount.toLocaleString("zh-TW")}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyCustomerHistory(group)}
                      className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                    >
                      複製紀錄給客人
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {group.orders.map((o) => (
                    <div
                      key={o.id}
                      className="border-l-2 border-[var(--accent-camel)] bg-[var(--bg-canvas)]/70 px-3 py-2 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink-main)]">
                          {o.order_no}（{formatShortDate(o.created_at)}）
                        </span>
                        <span className="text-[var(--ink-muted)]">
                          {ORDER_STATUS_LABELS[o.status]}・{SHIPPING_METHOD_LABELS[o.shipping_method]}
                        </span>
                      </div>
                      <ul className="space-y-0.5 pl-1">
                        {(o.order_items ?? []).map((item) => (
                          <li key={item.id} className="text-[var(--ink-main)]">
                            ・{item.product_title} × {item.quantity}
                            {item.custom_note ? `（備註：${item.custom_note}）` : ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
