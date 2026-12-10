"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useCart } from "@/components/CartProvider";
import { BRAND } from "@/lib/constants";
import { TW_ADDRESS_DATA, TW_CITIES } from "@/lib/twAddress";
import { IconArrowRight, IconLock } from "@/components/Icons";

type ShippingMethod = "711_myship" | "fami_good" | "post";
type PostPaymentMethod = "line_pay" | "jkopay" | "atm";
type InvoiceType = "two_part" | "three_part";

const SHIPPING_LABELS: Record<ShippingMethod, string> = {
  "711_myship": "7-11 賣貨便（免填地址）",
  fami_good: "全家好賣+（免填地址）",
  post: "郵寄包裹（填地址＋選付款）",
};

interface OrderSuccessData {
  orderNo: string;
  totalAmount: number;
  shippingMethod: ShippingMethod;
  summaryText: string;
}

export default function CheckoutPage() {
  const { items, subtotal, shippingConfig, clearCart } = useCart();

  const shippingFees: Record<ShippingMethod, number> = {
    "711_myship": shippingConfig.fee711,
    fami_good: shippingConfig.feeFami,
    post: shippingConfig.feePost,
  };
  const freeShippingThreshold = shippingConfig.freeShippingThreshold;

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerLineName, setCustomerLineName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");

  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>("711_myship");
  const [postPayment, setPostPayment] = useState<PostPaymentMethod>("line_pay");
  const [city, setCity] = useState("臺北市");
  const [district, setDistrict] = useState("大安區");
  const [postalCode, setPostalCode] = useState("106");
  const [addressDetail, setAddressDetail] = useState("");

  const [invoiceType, setInvoiceType] = useState<InvoiceType>("two_part");
  const [invoiceTaxId, setInvoiceTaxId] = useState("");
  const [invoiceTitle, setInvoiceTitle] = useState("");
  const [customerNote, setCustomerNote] = useState("");

  // 防機器人蜜罐（人類看不到也不會填）
  const [websiteTrap, setWebsiteTrap] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderResult, setOrderResult] = useState<OrderSuccessData | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // 手機送出訂單後強制捲回最頂端，立即呈現訂單完成資訊（避免停在頁尾）
  useEffect(() => {
    if (!orderResult) return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    const raf = requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });
    return () => cancelAnimationFrame(raf);
  }, [orderResult]);

  const shippingFee = subtotal >= freeShippingThreshold ? 0 : shippingFees[shippingMethod];
  const totalAmount = subtotal + shippingFee;

  function handleCityChange(nextCity: string) {
    setCity(nextCity);
    const list = TW_ADDRESS_DATA[nextCity] ?? [];
    if (list[0]) {
      setDistrict(list[0].name);
      setPostalCode(list[0].zip);
    }
  }

  function handleDistrictChange(nextDist: string) {
    setDistrict(nextDist);
    const list = TW_ADDRESS_DATA[city] ?? [];
    const found = list.find((d) => d.name === nextDist);
    if (found) setPostalCode(found.zip);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);

    if (items.length === 0) {
      setErrorMsg("購物提籃是空的，請先挑選商品。");
      return;
    }

    const cleanPhone = customerPhone.replace(/\D/g, "");
    if (cleanPhone.length < 9 || cleanPhone.length > 10) {
      setErrorMsg("請輸入正確的台灣手機號碼（例如 09xxxxxxxx）。");
      return;
    }

    if (shippingMethod === "post" && !addressDetail.trim()) {
      setErrorMsg("選擇郵寄包裹時，請填寫完整收件地址。");
      return;
    }

    if (invoiceType === "three_part") {
      if (!/^\d{8}$/.test(invoiceTaxId.trim())) {
        setErrorMsg("三聯式手寫發票請輸入 8 碼統一編號。");
        return;
      }
      if (!invoiceTitle.trim()) {
        setErrorMsg("三聯式手寫發票請輸入公司抬頭。");
        return;
      }
    }

    setSubmitting(true);
    try {
      const paymentMethod =
        shippingMethod === "711_myship"
          ? "myship_cod"
          : shippingMethod === "fami_good"
            ? "fami_cod"
            : postPayment;

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          websiteTrap,
          customerName: customerName.trim(),
          customerPhone: cleanPhone,
          customerLineName: customerLineName.trim(),
          customerEmail: customerEmail.trim(),
          shippingMethod,
          paymentMethod,
          shippingPostalCode: shippingMethod === "post" ? postalCode : null,
          shippingCity: shippingMethod === "post" ? city : null,
          shippingDistrict: shippingMethod === "post" ? district : null,
          shippingAddress: shippingMethod === "post" ? addressDetail.trim() : null,
          invoiceType,
          invoiceTaxId: invoiceType === "three_part" ? invoiceTaxId.trim() : null,
          invoiceTitle: invoiceType === "three_part" ? invoiceTitle.trim() : null,
          customerNote: customerNote.trim(),
          items: items.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            customNote: i.customNote,
          })),
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        orderNo?: string;
        totalAmount?: number;
      };

      if (!res.ok || !data.ok || !data.orderNo) {
        setErrorMsg(data.error ?? "送出訂單失敗，請稍後再試。");
        return;
      }

      const itemLines = items
        .map(
          (i) =>
            `・${i.title} × ${i.quantity}（NT$${(i.price * i.quantity).toLocaleString("zh-TW")}）${
              i.customNote ? `［備註：${i.customNote}］` : ""
            }`
        )
        .join("\n");

      const summaryText = [
        `【兜笑了官網訂單回報】`,
        `單號：${data.orderNo}`,
        `訂購人：${customerName.trim()}`,
        `取貨方式：${SHIPPING_LABELS[shippingMethod]}`,
        `明細：\n${itemLines}`,
        `總金額：NT$ ${(data.totalAmount ?? totalAmount).toLocaleString("zh-TW")}`,
        `發票：${invoiceType === "three_part" ? `三聯手寫（統編 ${invoiceTaxId.trim()}）` : "二聯手寫發票"}`,
      ].join("\n");

      setOrderResult({
        orderNo: data.orderNo,
        totalAmount: data.totalAmount ?? totalAmount,
        shippingMethod,
        summaryText,
      });
      try {
        localStorage.setItem("all_smiling_last_order_no", data.orderNo);
      } catch {
        // ignore
      }
      clearCart();
    } catch {
      setErrorMsg("網路連線異常，請再試一次。");
    } finally {
      setSubmitting(false);
    }
  }

  async function copySummaryAndOpenLine() {
    if (!orderResult) return;
    try {
      await navigator.clipboard.writeText(orderResult.summaryText);
      setCopiedSummary(true);
    } catch {
      setCopiedSummary(false);
    }
  }

  if (orderResult) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-14 sm:px-8 sm:py-20 space-y-8">
        <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-7 sm:p-10 space-y-6">
          <div className="space-y-2 border-b border-[var(--line-soft)] pb-5">
            <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
              ORDER RECEIVED
            </div>
            <h1 className="font-editorial text-2xl tracking-[0.1em] text-[var(--ink-main)]">
              訂單已送出，請至 LINE@ 完成回報
            </h1>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              系統已為您保留庫存 {BRAND.holdHours} 小時。請複製下方訂單資訊傳給官方 LINE@（{BRAND.lineAtId}）由粒沙為您對單。
            </p>
          </div>

          <div className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-4">
            <pre className="whitespace-pre-wrap font-sans text-xs leading-[1.9] text-[var(--ink-main)]">
              {orderResult.summaryText}
            </pre>
          </div>

          <div className="flex flex-wrap gap-3">
            <a
              href={`https://line.me/R/oaMessage/${BRAND.lineAtId}/?${encodeURIComponent(orderResult.summaryText)}`}
              target="_blank"
              rel="noreferrer"
              onClick={() => void copySummaryAndOpenLine()}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-6 py-2.5 text-xs tracking-[0.12em] text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)]"
            >
              <span>請按此複製訂單回傳官方Line@</span>
              <IconArrowRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void copySummaryAndOpenLine()}
              className="rounded-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-5 py-2.5 text-xs tracking-[0.12em] text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
            >
              {copiedSummary ? "已複製訂單文字！" : "僅複製訂單文字"}
            </button>
            {orderResult.shippingMethod === "711_myship" && (
              <a
                href={BRAND.myShipUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-5 py-2.5 text-xs tracking-[0.12em] text-[var(--ink-main)] hover:border-[var(--ink-main)]"
              >
                <span>7-11 賣貨便賣場</span>
              </a>
            )}
          </div>

          <div className="pt-2 text-xs text-[var(--ink-muted)]">
            之後隨時可憑「單號 {orderResult.orderNo} ＋ 下單手機」至{" "}
            <Link href="/track" className="border-b border-[var(--ink-main)] text-[var(--ink-main)]">
              查詢訂單
            </Link>{" "}
            追蹤製作與寄件進度。
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-xl px-5 py-20 text-center space-y-5">
        <h1 className="font-editorial text-2xl tracking-[0.1em] text-[var(--ink-main)]">
          購物提籃目前是空的
        </h1>
        <p className="text-xs text-[var(--ink-muted)]">先去挑選喜歡的春聯或手作小物吧。</p>
        <Link
          href="/shop"
          className="inline-flex items-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-6 py-2.5 text-xs tracking-[0.14em] text-[var(--ink-main)]"
        >
          <span>前往所有商品</span>
          <IconArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-12 sm:px-8 sm:py-16">
      <header className="border-b border-[var(--line-soft)] pb-6 space-y-2">
        <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
          CHECKOUT
        </div>
        <h1 className="font-editorial text-2xl tracking-[0.12em] text-[var(--ink-main)]">
          填寫取貨與訂購資料
        </h1>
        <p className="text-xs text-[var(--ink-muted)]">
          免註冊即可下單；超商取貨不收集住家地址，保護您的個人隱私。
        </p>
      </header>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* 左側表單 */}
        <div className="lg:col-span-7 space-y-8">
          {/* 隱藏防機器人蜜罐 */}
          <div className="hidden" aria-hidden="true">
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={websiteTrap}
              onChange={(e) => setWebsiteTrap(e.target.value)}
            />
          </div>

          {/* 1. 訂購人資料 */}
          <section className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4">
            <h2 className="font-editorial text-base tracking-[0.1em] text-[var(--ink-main)]">
              01 / 訂購人資料
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs text-[var(--ink-main)]">真實姓名 *</label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none focus:border-[var(--accent-camel)]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs text-[var(--ink-main)]">手機號碼（查單核對用）*</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="09xxxxxxxx"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none focus:border-[var(--accent-camel)]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs text-[var(--ink-main)]">LINE 顯示名稱（方便對單）</label>
                <input
                  type="text"
                  maxLength={40}
                  value={customerLineName}
                  onChange={(e) => setCustomerLineName(e.target.value)}
                  placeholder="選填"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none focus:border-[var(--accent-camel)]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs text-[var(--ink-main)]">Email（選填）</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="選填"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none focus:border-[var(--accent-camel)]"
                />
              </div>
            </div>
          </section>

          {/* 2. 取貨與付款 */}
          <section className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4">
            <h2 className="font-editorial text-base tracking-[0.1em] text-[var(--ink-main)]">
              02 / 取貨方式
            </h2>
            <div className="space-y-2.5 text-xs">
              {(["711_myship", "fami_good", "post"] as ShippingMethod[]).map((m) => (
                <label
                  key={m}
                  className={`flex items-center justify-between border p-3.5 cursor-pointer transition ${
                    shippingMethod === m
                      ? "border-[var(--ink-main)] bg-[var(--bg-band)]/60"
                      : "border-[var(--line-soft)] bg-[var(--bg-canvas)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 text-[var(--ink-main)]">
                    <input
                      type="radio"
                      name="shippingMethod"
                      checked={shippingMethod === m}
                      onChange={() => setShippingMethod(m)}
                    />
                    <span>{SHIPPING_LABELS[m]}</span>
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    {subtotal >= freeShippingThreshold ? "免運" : `NT$ ${shippingFees[m]}`}
                  </span>
                </label>
              ))}
            </div>

            {shippingMethod === "post" && (
              <div className="mt-4 space-y-4 border-t border-[var(--line-soft)] pt-4">
                <div className="space-y-1.5">
                  <label className="block text-xs text-[var(--ink-main)]">郵寄付款方式 *</label>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {[
                      { key: "line_pay" as const, label: "LINE Pay" },
                      { key: "jkopay" as const, label: "街口支付" },
                      { key: "atm" as const, label: "ATM 轉帳" },
                    ].map((pm) => (
                      <button
                        key={pm.key}
                        type="button"
                        onClick={() => setPostPayment(pm.key)}
                        className={`border py-2 text-center cursor-pointer transition ${
                          postPayment === pm.key
                            ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                            : "border-[var(--line-soft)] bg-[var(--bg-canvas)] text-[var(--ink-main)]"
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs text-[var(--ink-main)]">縣市 *</label>
                    <select
                      value={city}
                      onChange={(e) => handleCityChange(e.target.value)}
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                    >
                      {TW_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs text-[var(--ink-main)]">鄉鎮市區 *</label>
                    <select
                      value={district}
                      onChange={(e) => handleDistrictChange(e.target.value)}
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                    >
                      {(TW_ADDRESS_DATA[city] ?? []).map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs text-[var(--ink-main)]">郵遞區號</label>
                    <input
                      type="text"
                      readOnly
                      value={postalCode}
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-band)]/50 px-2.5 py-2 text-xs text-[var(--ink-muted)]"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs text-[var(--ink-main)]">詳細街道地址 *</label>
                  <input
                    type="text"
                    required
                    value={addressDetail}
                    onChange={(e) => setAddressDetail(e.target.value)}
                    placeholder="路／街／巷／弄／號／樓"
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none focus:border-[var(--accent-camel)]"
                  />
                </div>
              </div>
            )}
          </section>

          {/* 3. 手寫發票與備註 */}
          <section className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-4">
            <h2 className="font-editorial text-base tracking-[0.1em] text-[var(--ink-main)]">
              03 / 手寫發票與備註
            </h2>
            <p className="text-[11px] text-[var(--ink-muted)]">{BRAND.invoiceNote}</p>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <button
                type="button"
                onClick={() => setInvoiceType("two_part")}
                className={`border py-2.5 cursor-pointer ${
                  invoiceType === "two_part"
                    ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                    : "border-[var(--line-soft)] bg-[var(--bg-canvas)] text-[var(--ink-main)]"
                }`}
              >
                二聯式手寫發票（個人）
              </button>
              <button
                type="button"
                onClick={() => setInvoiceType("three_part")}
                className={`border py-2.5 cursor-pointer ${
                  invoiceType === "three_part"
                    ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                    : "border-[var(--line-soft)] bg-[var(--bg-canvas)] text-[var(--ink-main)]"
                }`}
              >
                三聯式手寫發票（統編）
              </button>
            </div>

            {invoiceType === "three_part" && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-xs text-[var(--ink-main)]">統一編號（8 碼）*</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={invoiceTaxId}
                    onChange={(e) => setInvoiceTaxId(e.target.value.replace(/\D/g, ""))}
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs text-[var(--ink-main)]">公司抬頭 *</label>
                  <input
                    type="text"
                    required
                    value={invoiceTitle}
                    onChange={(e) => setInvoiceTitle(e.target.value)}
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-sm outline-none"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs text-[var(--ink-main)]">訂單備註（選填）</label>
              <textarea
                rows={2}
                maxLength={200}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="例如：需與先前訂單併單、特殊包裝需求"
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-xs outline-none"
              />
            </div>
          </section>
        </div>

        {/* 右側訂單摘要 */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 border border-[var(--line-soft)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-5">
            <h2 className="font-editorial text-base tracking-[0.1em] text-[var(--ink-main)] border-b border-[var(--line-soft)] pb-3">
              訂單明細（{items.reduce((s, i) => s + i.quantity, 0)} 件）
            </h2>

            <ul className="space-y-3 text-xs">
              {items.map((item) => (
                <li
                  key={`${item.productId}::${item.customNote}`}
                  className="flex justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[var(--ink-main)]">
                      {item.title} × {item.quantity}
                    </div>
                    {item.customNote && (
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        備註：{item.customNote}
                      </div>
                    )}
                  </div>
                  <span className="shrink-0 text-[var(--ink-main)]">
                    NT$ {(item.price * item.quantity).toLocaleString("zh-TW")}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="space-y-2 border-t border-[var(--line-soft)] pt-4 text-xs">
              <div className="flex justify-between text-[var(--ink-muted)]">
                <dt>商品小計</dt>
                <dd>NT$ {subtotal.toLocaleString("zh-TW")}</dd>
              </div>
              <div className="flex justify-between text-[var(--ink-muted)]">
                <dt>運費</dt>
                <dd>{shippingFee === 0 ? "滿額免運" : `NT$ ${shippingFee}`}</dd>
              </div>
              <div className="flex justify-between border-t border-[var(--line-soft)] pt-3 font-editorial text-base text-[var(--ink-main)]">
                <dt>應付總額</dt>
                <dd>NT$ {totalAmount.toLocaleString("zh-TW")}</dd>
              </div>
            </dl>

            {errorMsg && (
              <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] p-3 text-xs text-[var(--accent-cny)]">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] py-3 text-xs tracking-[0.18em] text-[var(--bg-canvas)] transition hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "送出訂單中..." : "確認送出訂單"}
            </button>

            <div className="flex items-start gap-2 text-[11px] text-[var(--ink-muted)]">
              <IconLock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>本站不儲存信用卡資料；送出後保留庫存 {BRAND.holdHours} 小時。</span>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}
