"use client";

import { useState, type FormEvent } from "react";
import { BRAND } from "@/lib/constants";
import { copyTextWithFallback } from "@/lib/clipboard";
import { IconArrowRight, IconEye, IconEyeOff, IconLock } from "@/components/Icons";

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

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function maskPhone(phone: string): string {
  if (phone.length < 7) return "＊＊＊＊";
  return `${phone.slice(0, 4)}-***-${phone.slice(-3)}`;
}

export default function TrackOrderPage() {
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [verifiedName, setVerifiedName] = useState("");
  const [verifiedPhone, setVerifiedPhone] = useState("");
  const [revealPii, setRevealPii] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<TrackedOrder[]>([]);
  const [copiedOrderNo, setCopiedOrderNo] = useState<string | null>(null);

  function buildOrderReportText(order: TrackedOrder): { fullText: string; oaText: string } {
    const itemLines = order.items
      .map(
        (i) =>
          `・${i.product_title} × ${i.quantity}（NT$${(i.unit_price * i.quantity).toLocaleString("zh-TW")}）${
            i.custom_note ? `［備註：${i.custom_note}］` : ""
          }`
      )
      .join("\n");

    const fullText = [
      order.campaignBatch
        ? `【兜笑了官網檔期加單｜${order.campaignBatch.campaignName}】`
        : `【兜笑了官網訂單回報】`,
      `單號：${order.orderNo}`,
      `訂購人：${verifiedName}`,
      `取貨方式：${order.shippingLabel}`,
      `明細：\n${itemLines}`,
      order.campaignBatch
        ? `本筆小計：NT$ ${order.totalAmount.toLocaleString("zh-TW")}（檔期累單中，到貨統一結算運費）`
        : `總金額：NT$ ${order.totalAmount.toLocaleString("zh-TW")}`,
    ].join("\n");

    const totalQty = order.items.reduce((s, i) => s + i.quantity, 0);
    const compactText = [
      order.campaignBatch
        ? `【兜笑了官網檔期加單｜${order.campaignBatch.campaignName}】`
        : `【兜笑了官網訂單回報】`,
      `單號：${order.orderNo}`,
      `訂購人：${verifiedName}`,
      `取貨方式：${order.shippingLabel}`,
      `共 ${totalQty} 件，金額：NT$ ${order.totalAmount.toLocaleString("zh-TW")}`,
      `（完整明細已於官網送出，請協助對單）`,
    ].join("\n");

    return {
      fullText,
      oaText: encodeURIComponent(fullText).length > 1500 ? compactText : fullText,
    };
  }

  async function handleCopyOrder(order: TrackedOrder) {
    const { fullText } = buildOrderReportText(order);
    const ok = await copyTextWithFallback(fullText);
    if (ok) {
      setCopiedOrderNo(order.orderNo);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setResults([]);
    setRevealPii(false);

    const cleanName = customerName.normalize("NFKC").trim();
    const halfPhone = phone.normalize("NFKC").replace(/\D/g, "");
    const cleanPhone =
      halfPhone.startsWith("8869") && halfPhone.length === 12
        ? `0${halfPhone.slice(3)}`
        : halfPhone;

    if (!cleanName || cleanPhone.length < 9) {
      setErrorMsg("請完整輸入「訂購人姓名」與「下單手機號碼」進行核對。");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/orders/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerName: cleanName, phone: cleanPhone }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        orders?: TrackedOrder[];
      };

      if (!res.ok || !data.ok || !Array.isArray(data.orders) || data.orders.length === 0) {
        setErrorMsg(data.error ?? "查無符合的訂單，請確認訂購人姓名與手機號碼是否正確。");
        return;
      }

      setVerifiedName(cleanName);
      setVerifiedPhone(cleanPhone);
      setResults(data.orders);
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
          免登入、免記訂單編號即可查詢！為保護顧客個資，輸入下單時填寫的「訂購人姓名」與「手機號碼」即可查看您的全部訂單與寄件進度。
        </p>
      </header>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="mt-10 border border-[var(--line-soft)] bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6"
      >
        <div className="space-y-2">
          <label
            htmlFor="customerName"
            className="block text-xs tracking-[0.12em] text-[var(--ink-main)]"
          >
            訂購人姓名
          </label>
          <input
            id="customerName"
            type="text"
            required
            maxLength={40}
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="請輸入下單時填寫的真實姓名"
            className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent-camel)]"
          />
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
          {loading ? "核對查詢中..." : "查詢我的訂單"}
        </button>

        {errorMsg && (
          <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] p-4 text-xs leading-relaxed text-[var(--accent-cny)]">
            {errorMsg}
          </div>
        )}

        {results.length > 0 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[var(--ink-main)]">
                共找到 {results.length} 筆訂單紀錄（由新到舊）
              </div>
              <button
                type="button"
                onClick={() => setRevealPii((prev) => !prev)}
                aria-pressed={revealPii}
                className="inline-flex min-h-[34px] items-center gap-1.5 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
              >
                {revealPii ? (
                  <>
                    <IconEyeOff className="h-4 w-4" />
                    <span>隱藏個資</span>
                  </>
                ) : (
                  <>
                    <IconEye className="h-4 w-4" />
                    <span>顯示完整個資</span>
                  </>
                )}
              </button>
            </div>

            {results.map((order) => (
              <div
                key={order.orderNo}
                className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-soft)] pb-3">
                  <div>
                    <div className="font-editorial text-sm tracking-[0.08em] text-[var(--ink-main)]">
                      {order.orderNo}
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      下單時間：{formatDate(order.createdAt)}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[var(--accent-camel)]">
                    {order.statusLabel}
                  </span>
                </div>

                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[var(--ink-muted)]">訂購人</dt>
                    <dd className="text-[var(--ink-main)]">
                      {revealPii ? verifiedName : order.maskedName}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--ink-muted)]">聯絡手機</dt>
                    <dd className="font-mono text-[var(--ink-main)]">
                      {revealPii ? verifiedPhone : maskPhone(verifiedPhone)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--ink-muted)]">取貨方式</dt>
                    <dd className="text-[var(--ink-main)]">{order.shippingLabel}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[var(--ink-muted)]">訂單總額</dt>
                    <dd className="font-bold text-[var(--ink-main)]">
                      NT$ {order.totalAmount.toLocaleString("zh-TW")}
                    </dd>
                  </div>
                  {order.trackingNumber && (
                    <div className="flex justify-between">
                      <dt className="text-[var(--ink-muted)]">寄件編號</dt>
                      <dd className="font-mono text-[var(--ink-main)]">{order.trackingNumber}</dd>
                    </div>
                  )}
                </dl>

                {order.items.length > 0 && (
                  <div className="border-t border-[var(--line-soft)] pt-3 space-y-1.5 text-xs">
                    <div className="text-[11px] text-[var(--ink-muted)]">訂購品項</div>
                    {order.items.map((item, idx) => (
                      <div key={idx} className="space-y-0.5">
                        <div className="flex justify-between text-[var(--ink-main)]">
                          <span>
                            {item.product_title} × {item.quantity}
                          </span>
                          <span>NT$ {(item.unit_price * item.quantity).toLocaleString("zh-TW")}</span>
                        </div>
                        {item.custom_note && (
                          <div className="text-[11px] text-[var(--accent-camel)]">
                            客製備註：{item.custom_note}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {order.status !== "cancelled" && order.status !== "expired" && (
                  <div
                    className={`border-t border-[var(--line-soft)] pt-3 space-y-2 ${
                      order.status === "pending_confirm"
                        ? "bg-[var(--accent-butter)]/35 -mx-5 px-5 py-3 border-b"
                        : ""
                    }`}
                  >
                    {order.status === "pending_confirm" && (
                      <div className="text-[11px] font-medium text-[var(--ink-main)]">
                        尚未完成 LINE@ 回報？點下方按鈕即可重新複製並補傳給官方 LINE@：
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`https://line.me/R/oaMessage/${BRAND.lineAtId}/?${encodeURIComponent(
                          buildOrderReportText(order).oaText
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => void handleCopyOrder(order)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-4 py-2 text-xs font-bold text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)]"
                      >
                        <span>補傳訂單至官方 LINE@</span>
                        <IconArrowRight className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyOrder(order)}
                        className="inline-flex items-center justify-center rounded-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                      >
                        {copiedOrderNo === order.orderNo
                          ? "✓ 已複製訂單文字"
                          : "僅複製訂單文字"}
                      </button>
                    </div>
                  </div>
                )}

                {order.campaignBatch && (
                  <div className="border border-[var(--ink-main)] bg-[var(--accent-butter)]/35 p-4 space-y-2.5 text-xs">
                    <div className="font-bold text-[var(--ink-main)]">
                      【{order.campaignBatch.campaignName}】您的本檔期累計總覽（共{" "}
                      {order.campaignBatch.orderCount} 筆加單）
                    </div>
                    <div className="text-[var(--ink-muted)]">
                      包含單號：{order.campaignBatch.allOrderNos.join("、")}
                    </div>
                    <div className="space-y-1 border-t border-[var(--line-soft)] pt-2">
                      {order.campaignBatch.combinedItems.map((ci, idx) => (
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
                        NT$ {order.campaignBatch.combinedSubtotal.toLocaleString("zh-TW")}
                      </span>
                    </div>
                    {order.campaignBatch.freeShippingThreshold < 999999 && (
                      <div className="text-[var(--ink-muted)]">
                        {order.campaignBatch.combinedSubtotal >=
                        order.campaignBatch.freeShippingThreshold
                          ? "已達本檔期免運門檻！"
                          : `再加購 NT$ ${(
                              order.campaignBatch.freeShippingThreshold -
                              order.campaignBatch.combinedSubtotal
                            ).toLocaleString("zh-TW")} 即可達免運門檻`}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-start gap-2 pt-2 text-[11px] text-[var(--ink-muted)]">
          <IconLock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            若查詢不到訂單或需修改資料，請直接私訊官方 LINE@（{BRAND.lineAtId}）由粒沙為您協助。
          </span>
        </div>
      </form>
    </div>
  );
}
