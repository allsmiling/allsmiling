"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BRAND } from "@/lib/constants";
import { IconLock } from "@/components/Icons";

interface TrackedOrder {
  orderNo: string;
  maskedName: string;
  status: string;
  statusLabel: string;
  shippingLabel: string;
  totalAmount: number;
  trackingNumber: string;
  createdAt: string;
  items: Array<{
    product_title: string;
    quantity: number;
    unit_price: number;
    custom_note?: string;
  }>;
  campaignBatch?: {
    campaignName: string;
    campaignStatus: string;
    orderCount: number;
    allOrderNos: string[];
    combinedSubtotal: number;
    freeShippingThreshold: number;
    combinedItems: Array<{ title: string; quantity: number; unitPrice: number }>;
  } | null;
}

export default function TrackOrderPage() {
  const [orderNo, setOrderNo] = useState("");
  const [phone, setPhone] = useState("");
  const [lastOrderNo, setLastOrderNo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<TrackedOrder | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("all_smiling_last_order_no");
      if (saved) setLastOrderNo(saved);
    } catch {
      // ignore
    }
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setResult(null);

    const cleanOrder = orderNo.normalize("NFKC").replace(/\s+/g, "").toUpperCase();
    const halfPhone = phone.normalize("NFKC").replace(/\D/g, "");
    const cleanPhone =
      halfPhone.startsWith("8869") && halfPhone.length === 12
        ? `0${halfPhone.slice(3)}`
        : halfPhone;

    if (!cleanOrder || cleanPhone.length < 9) {
      setErrorMsg("請完整輸入「訂單編號」與「下單手機號碼」進行雙重核對。");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/orders/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNo: cleanOrder, phone: cleanPhone }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        order?: TrackedOrder;
      };

      if (!res.ok || !data.ok || !data.order) {
        setErrorMsg(data.error ?? "查無符合的訂單，請確認單號與手機號碼。");
        return;
      }

      setResult(data.order);
    } catch {
      setErrorMsg("查詢失敗，請檢查網路連線後重試。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl px-5 py-14 sm:px-8 sm:py-20">
      <header className="border-b border-[var(--line-soft)] pb-8 space-y-3">
        <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
          ORDER TRACKING
        </div>
        <h1 className="font-editorial text-2xl tracking-[0.12em] text-[var(--ink-main)] sm:text-3xl">
          查詢訂單進度
        </h1>
        <p className="text-xs leading-[1.95] text-[var(--ink-muted)]">
          免登入即可查詢製作與寄件進度。為保護顧客個資，查詢需同時核對「訂單編號」與「下單手機號碼」。
        </p>
      </header>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="mt-10 border border-[var(--line-soft)] bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6"
      >
        <div className="space-y-2">
          <label htmlFor="orderNo" className="block text-xs tracking-[0.12em] text-[var(--ink-main)]">
            訂單編號
          </label>
          <input
            id="orderNo"
            type="text"
            required
            value={orderNo}
            onChange={(e) => setOrderNo(e.target.value)}
            placeholder="例如：AS261208-XXXX"
            className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent-camel)]"
          />
          {lastOrderNo && (
            <button
              type="button"
              onClick={() => setOrderNo(lastOrderNo)}
              className="text-xs text-[var(--accent-camel)] underline cursor-pointer"
            >
              帶入此手機最近一筆單號：{lastOrderNo}
            </button>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="phone" className="block text-xs tracking-[0.12em] text-[var(--ink-main)]">
            下單手機號碼
          </label>
          <input
            id="phone"
            type="tel"
            inputMode="numeric"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="09xxxxxxxx"
            className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent-camel)]"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] py-3 text-xs tracking-[0.18em] text-[var(--bg-canvas)] transition hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {loading ? "核對查詢中..." : "雙重核對並查詢"}
        </button>

        {errorMsg && (
          <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] p-4 text-xs leading-relaxed text-[var(--accent-cny)]">
            {errorMsg}
          </div>
        )}

        {result && (
          <div className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-5 space-y-4">
            <div className="flex items-baseline justify-between border-b border-[var(--line-soft)] pb-3">
              <span className="font-editorial text-sm tracking-[0.08em] text-[var(--ink-main)]">
                {result.orderNo}
              </span>
              <span className="text-xs text-[var(--accent-camel)]">{result.statusLabel}</span>
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-[var(--ink-muted)]">訂購人</dt>
                <dd className="text-[var(--ink-main)]">{result.maskedName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--ink-muted)]">取貨方式</dt>
                <dd className="text-[var(--ink-main)]">{result.shippingLabel}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--ink-muted)]">訂單總額</dt>
                <dd className="text-[var(--ink-main)]">
                  NT$ {result.totalAmount.toLocaleString("zh-TW")}
                </dd>
              </div>
              {result.trackingNumber && (
                <div className="flex justify-between">
                  <dt className="text-[var(--ink-muted)]">寄件編號</dt>
                  <dd className="font-mono text-[var(--ink-main)]">{result.trackingNumber}</dd>
                </div>
              )}
            </dl>

            {result.items.length > 0 && (
              <div className="border-t border-[var(--line-soft)] pt-3 space-y-1.5 text-xs">
                <div className="text-[11px] text-[var(--ink-muted)]">訂購品項</div>
                {result.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between text-[var(--ink-main)]">
                    <span>
                      {item.product_title} × {item.quantity}
                    </span>
                    <span>NT$ {(item.unit_price * item.quantity).toLocaleString("zh-TW")}</span>
                  </div>
                ))}
              </div>
            )}
            {result.campaignBatch && (
              <div className="border border-[var(--ink-main)] bg-[var(--accent-butter)]/35 p-4 space-y-2.5 text-xs">
                <div className="font-bold text-[var(--ink-main)]">
                  【{result.campaignBatch.campaignName}】您的本檔期累計總覽（共{" "}
                  {result.campaignBatch.orderCount} 筆加單）
                </div>
                <div className="text-[var(--ink-muted)]">
                  包含單號：{result.campaignBatch.allOrderNos.join("、")}
                </div>
                <div className="space-y-1 border-t border-[var(--line-soft)] pt-2">
                  {result.campaignBatch.combinedItems.map((ci, idx) => (
                    <div key={idx} className="flex justify-between text-[var(--ink-main)]">
                      <span>
                        ・{ci.title} × {ci.quantity}
                      </span>
                      <span>NT$ {(ci.unitPrice * ci.quantity).toLocaleString("zh-TW")}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between border-t border-[var(--line-soft)] pt-2 font-bold text-[var(--ink-main)]">
                  <span>本檔期累計商品金額</span>
                  <span>
                    NT$ {result.campaignBatch.combinedSubtotal.toLocaleString("zh-TW")}
                  </span>
                </div>
                {result.campaignBatch.freeShippingThreshold < 999999 && (
                  <div className="text-[var(--ink-muted)]">
                    {result.campaignBatch.combinedSubtotal >=
                    result.campaignBatch.freeShippingThreshold
                      ? "已達本檔期免運門檻！"
                      : `再加購 NT$ ${(
                          result.campaignBatch.freeShippingThreshold -
                          result.campaignBatch.combinedSubtotal
                        ).toLocaleString("zh-TW")} 即可達免運門檻`}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-start gap-2 pt-2 text-[11px] text-[var(--ink-muted)]">
          <IconLock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            忘記單號請直接私訊官方 LINE@（{BRAND.lineAtId}）由粒沙為您查詢。
          </span>
        </div>
      </form>
    </div>
  );
}
