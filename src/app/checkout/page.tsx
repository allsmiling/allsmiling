"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useCart } from "@/components/CartProvider";
import { BRAND } from "@/lib/constants";
import { TW_ADDRESS_DATA, TW_CITIES } from "@/lib/twAddress";
import { copyTextWithFallback } from "@/lib/clipboard";
import { IconArrowRight, IconLock } from "@/components/Icons";

type ShippingMethod = "711_myship" | "fami_good" | "post";
type PostPaymentMethod = "line_pay" | "jkopay" | "atm";
type InvoiceType = "two_part" | "three_part";

const POST_PAYMENT_LABELS: Record<PostPaymentMethod, string> = {
  line_pay: "LINE Pay",
  jkopay: "街口支付",
  atm: "ATM 轉帳",
};

const SHIPPING_LABELS: Record<ShippingMethod, string> = {
  "711_myship": "7-11 賣貨便（免填地址）",
  fami_good: "全家好賣+（免填地址）",
  post: "郵寄包裹（填地址＋選付款）",
};

const CHECKOUT_PROFILE_KEY = "all_smiling_checkout_profile_v1";

interface SavedCheckoutProfile {
  customerName: string;
  customerPhone: string;
  customerLineName: string;
  customerEmail: string;
  shippingMethod?: ShippingMethod;
  postPayment?: PostPaymentMethod;
  city?: string;
  district?: string;
  postalCode?: string;
  addressDetail?: string;
  invoiceType?: InvoiceType;
  invoiceTaxId?: string;
  invoiceTitle?: string;
}

interface OrderSuccessData {
  orderNo: string;
  campaignName?: string | null;
  totalAmount: number;
  shippingMethod: ShippingMethod;
  summaryText: string;
  oaMessageText: string;
}

export default function CheckoutPage() {
  const { items, subtotal, shippingConfig, clearCart } = useCart();

  const shippingFees: Record<ShippingMethod, number> = {
    "711_myship": shippingConfig.fee711,
    fami_good: shippingConfig.feeFami,
    post: shippingConfig.feePost,
  };
  const freeShippingThreshold = shippingConfig.freeShippingThreshold;
  const enabledShippingMethods =
    shippingConfig.enabledShippingMethods.length > 0
      ? shippingConfig.enabledShippingMethods
      : (["711_myship", "fami_good", "post"] as ShippingMethod[]);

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
  const submittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderResult, setOrderResult] = useState<OrderSuccessData | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [profileRestored, setProfileRestored] = useState(false);

  const hasInStock = items.some((i) => i.status === "in_stock");
  const hasPreorder = items.some((i) => i.status === "preorder");
  const hasMixedOrder = hasInStock && hasPreorder;
  const activeCampaignItem = items.find((i) => Boolean(i.campaignId));
  const isCampaignBatch = Boolean(activeCampaignItem);

  // 載入上次儲存的訂購人資料，讓分次下單／檔期加單免重打
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const raw = localStorage.getItem(CHECKOUT_PROFILE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<SavedCheckoutProfile>;
        if (!saved || typeof saved !== "object") return;
        let restoredAny = false;
        if (typeof saved.customerName === "string" && saved.customerName) {
          setCustomerName(saved.customerName);
          restoredAny = true;
        }
        if (typeof saved.customerPhone === "string" && saved.customerPhone) {
          setCustomerPhone(saved.customerPhone);
          restoredAny = true;
        }
        if (typeof saved.customerLineName === "string" && saved.customerLineName) {
          setCustomerLineName(saved.customerLineName);
          restoredAny = true;
        }
        if (typeof saved.customerEmail === "string" && saved.customerEmail) {
          setCustomerEmail(saved.customerEmail);
        }
        if (
          saved.shippingMethod === "711_myship" ||
          saved.shippingMethod === "fami_good" ||
          saved.shippingMethod === "post"
        ) {
          setShippingMethod(saved.shippingMethod);
        }
        if (
          saved.postPayment === "line_pay" ||
          saved.postPayment === "jkopay" ||
          saved.postPayment === "atm"
        ) {
          setPostPayment(saved.postPayment);
        }
        if (typeof saved.city === "string" && TW_ADDRESS_DATA[saved.city]) {
          setCity(saved.city);
          const distList = TW_ADDRESS_DATA[saved.city] ?? [];
          const matchedDist = distList.find((d) => d.name === saved.district);
          if (matchedDist) {
            setDistrict(matchedDist.name);
            setPostalCode(matchedDist.zip);
          }
        }
        if (typeof saved.addressDetail === "string" && saved.addressDetail) {
          setAddressDetail(saved.addressDetail);
        }
        if (saved.invoiceType === "two_part" || saved.invoiceType === "three_part") {
          setInvoiceType(saved.invoiceType);
        }
        if (typeof saved.invoiceTaxId === "string" && saved.invoiceTaxId) {
          setInvoiceTaxId(saved.invoiceTaxId);
        }
        if (typeof saved.invoiceTitle === "string" && saved.invoiceTitle) {
          setInvoiceTitle(saved.invoiceTitle);
        }
        if (restoredAny) {
          setProfileRestored(true);
        }
      } catch {
        // ignore corrupted storage
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // 關鍵修復：只要購物提籃有新商品，立即清除上一筆訂單完成畫面（避免 Next.js 頁面快取殘留舊單）
  useEffect(() => {
    if (items.length === 0 || !orderResult) return;
    const timer = setTimeout(() => {
      setOrderResult(null);
      setCopyStatus("idle");
      setErrorMsg(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [items.length, orderResult]);

  // 若目前選取的取貨方式已被後台關閉，自動切回第一個開放的取貨方式
  useEffect(() => {
    if (!enabledShippingMethods.includes(shippingMethod)) {
      setShippingMethod(enabledShippingMethods[0]);
    }
  }, [enabledShippingMethods, shippingMethod]);

  // 手機送出訂單後強制捲回最頂端，立即呈現訂單完成資訊（避免停在頁尾）
  useEffect(() => {
    if (!orderResult) return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    const raf = requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });
    return () => cancelAnimationFrame(raf);
  }, [orderResult]);

  const shippingFee = isCampaignBatch
    ? 0
    : subtotal >= freeShippingThreshold
      ? 0
      : shippingFees[shippingMethod];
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
    if (submittingRef.current) return;
    setErrorMsg(null);

    if (items.length === 0) {
      setErrorMsg("購物提籃是空的，請先挑選商品。");
      return;
    }

    const halfPhone = customerPhone.normalize("NFKC").replace(/\D/g, "");
    const cleanPhone =
      halfPhone.startsWith("8869") && halfPhone.length === 12
        ? `0${halfPhone.slice(3)}`
        : halfPhone;
    if (cleanPhone.length < 9 || cleanPhone.length > 10) {
      setErrorMsg("請輸入正確的台灣手機號碼（例如 09xxxxxxxx）。");
      return;
    }

    if (!customerLineName.trim()) {
      setErrorMsg("請填寫您的 LINE 顯示名稱，方便粒沙在官方 LINE@ 找到您對單。");
      return;
    }

    if (shippingMethod === "post" && !addressDetail.trim()) {
      setErrorMsg("選擇郵寄包裹時，請填寫完整收件地址。");
      return;
    }

    const cleanTaxId = invoiceTaxId.normalize("NFKC").replace(/\D/g, "");
    if (invoiceType === "three_part") {
      if (!/^\d{8}$/.test(cleanTaxId)) {
        setErrorMsg("三聯式手寫發票請輸入 8 碼統一編號。");
        return;
      }
      if (!invoiceTitle.trim()) {
        setErrorMsg("三聯式手寫發票請輸入公司抬頭。");
        return;
      }
    }

    submittingRef.current = true;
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
          invoiceTaxId: invoiceType === "three_part" ? cleanTaxId : null,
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
        campaignName?: string | null;
        totalAmount?: number;
        items?: Array<{
          title: string;
          unitPrice: number;
          quantity: number;
          customNote: string;
        }>;
      };

      if (!res.ok || !data.ok || !data.orderNo) {
        setErrorMsg(data.error ?? "送出訂單失敗，請稍後再試。");
        return;
      }

      const verifiedItems =
        Array.isArray(data.items) && data.items.length > 0
          ? data.items
          : items.map((i) => ({
              title: i.title,
              unitPrice: i.price,
              quantity: i.quantity,
              customNote: i.customNote,
            }));

      const itemLines = verifiedItems
        .map(
          (i) =>
            `・${i.title} × ${i.quantity}（NT$${(i.unitPrice * i.quantity).toLocaleString("zh-TW")}）${
              i.customNote ? `［備註：${i.customNote}］` : ""
            }`
        )
        .join("\n");

      const finalTotal = data.totalAmount ?? totalAmount;
      const totalItemCount = verifiedItems.reduce((s, i) => s + i.quantity, 0);

      const resolvedCampaignName = data.campaignName ?? activeCampaignItem?.campaignName ?? null;
      const summaryLines = [
        resolvedCampaignName
          ? `【兜笑了官網檔期加單｜${resolvedCampaignName}】`
          : `【兜笑了官網訂單回報】`,
        `單號：${data.orderNo}`,
        `訂購人：${customerName.trim()}`,
        `取貨方式：${SHIPPING_LABELS[shippingMethod]}`,
        ...(shippingMethod === "post"
          ? [`付款方式：${POST_PAYMENT_LABELS[postPayment]}`]
          : []),
        `明細：\n${itemLines}`,
        resolvedCampaignName
          ? `本筆小計：NT$ ${finalTotal.toLocaleString("zh-TW")}（檔期累單中，到貨統一結算運費）`
          : `總金額：NT$ ${finalTotal.toLocaleString("zh-TW")}`,
        `發票：${
          invoiceType === "three_part"
            ? `三聯手寫（統編 ${cleanTaxId}／抬頭 ${invoiceTitle.trim()}）`
            : "二聯手寫發票"
        }`,
        ...(customerNote.trim() ? [`訂單備註：${customerNote.trim()}`] : []),
      ];
      const summaryText = summaryLines.join("\n");

      // 防止多品項時 LINE oaMessage URL 超過長度上限被截斷
      const compactOaText = [
        resolvedCampaignName
          ? `【兜笑了官網檔期加單｜${resolvedCampaignName}】`
          : `【兜笑了官網訂單回報】`,
        `單號：${data.orderNo}`,
        `訂購人：${customerName.trim()}`,
        `取貨方式：${SHIPPING_LABELS[shippingMethod]}`,
        ...(shippingMethod === "post"
          ? [`付款方式：${POST_PAYMENT_LABELS[postPayment]}`]
          : []),
        `共 ${totalItemCount} 件，金額：NT$ ${finalTotal.toLocaleString("zh-TW")}`,
        `（完整明細已於官網送出，請協助對單）`,
      ].join("\n");

      const oaMessageText =
        encodeURIComponent(summaryText).length > 1500 ? compactOaText : summaryText;

      setOrderResult({
        orderNo: data.orderNo,
        campaignName: resolvedCampaignName,
        totalAmount: finalTotal,
        shippingMethod,
        summaryText,
        oaMessageText,
      });
      setCopyStatus("idle");
      setCustomerNote("");
      try {
        localStorage.setItem("all_smiling_last_order_no", data.orderNo);
        const profileToSave: SavedCheckoutProfile = {
          customerName: customerName.trim(),
          customerPhone: cleanPhone,
          customerLineName: customerLineName.trim(),
          customerEmail: customerEmail.trim(),
          shippingMethod,
          postPayment,
          ...(shippingMethod === "post"
            ? {
                city,
                district,
                postalCode,
                addressDetail: addressDetail.trim(),
              }
            : {}),
          invoiceType,
          ...(invoiceType === "three_part"
            ? {
                invoiceTaxId: cleanTaxId,
                invoiceTitle: invoiceTitle.trim(),
              }
            : {}),
        };
        localStorage.setItem(CHECKOUT_PROFILE_KEY, JSON.stringify(profileToSave));
        setProfileRestored(true);
      } catch {
        // ignore
      }
      clearCart();
    } catch {
      setErrorMsg("網路連線異常，請再試一次。");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function copySummaryText() {
    if (!orderResult) return;
    const ok = await copyTextWithFallback(orderResult.summaryText);
    setCopyStatus(ok ? "copied" : "failed");
  }

  function handleClearSavedProfile() {
    setCustomerName("");
    setCustomerPhone("");
    setCustomerLineName("");
    setCustomerEmail("");
    setAddressDetail("");
    setInvoiceType("two_part");
    setInvoiceTaxId("");
    setInvoiceTitle("");
    setCustomerNote("");
    setProfileRestored(false);
    try {
      localStorage.removeItem(CHECKOUT_PROFILE_KEY);
    } catch {
      // ignore
    }
  }

  if (orderResult && items.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-14 sm:px-8 sm:py-20 space-y-8">
        <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)] p-7 sm:p-10 space-y-6">
          <div className="space-y-2 border-b border-[var(--line-soft)] pb-5">
            <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
              ORDER RECEIVED
            </div>
            <h1 className="font-editorial text-2xl tracking-[0.1em] text-[var(--ink-main)]">
              {orderResult.campaignName
                ? `已加入【${orderResult.campaignName}】累單！`
                : "訂單已送出，請至 LINE@ 完成回報"}
            </h1>
            {orderResult.campaignName ? (
              <div className="mt-2 border border-[var(--ink-main)] bg-[var(--accent-butter)]/45 p-3.5 text-xs leading-relaxed text-[var(--ink-main)] space-y-1">
                <p>
                  <strong>本檔期可持續加單：</strong>
                  結單前只要輸入同一支手機號碼，系統都會自動幫您累計在一起，到貨後統一結算一次運費與免運！
                </p>
                <p>
                  若這是您本檔期<strong>第一次加單</strong>，請點下方按鈕回報官方 LINE@（{BRAND.lineAtId}）登記聯絡方式；若之前已回報過，亦可再傳一次留底。
                </p>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                系統已為您保留庫存 {BRAND.holdHours} 小時。請點擊下方按鈕將訂單資訊傳給官方 LINE@（{BRAND.lineAtId}）由粒沙為您對單。
              </p>
            )}
            {orderResult.shippingMethod === "post" && (
              <div className="mt-2 border border-[var(--accent-camel)] bg-[var(--bg-band)]/75 p-3 text-xs text-[var(--ink-main)]">
                郵寄付款提醒：<strong>請先回報 LINE@ 對單，請勿先行匯款</strong>；待粒沙確認庫存與金額後，將提供匯款帳號或付款連結（請於 {BRAND.holdHours} 小時內完成付款）。
              </div>
            )}
            {orderResult.shippingMethod === "711_myship" && (
              <div className="mt-2 border-2 border-[var(--accent-cny)] bg-[var(--accent-cny)] px-4 py-3.5 text-sm font-bold leading-relaxed text-white">
                7-11 賣貨便提醒：請先回報 LINE@ 由粒沙確認金額與併單後，再依指示至賣貨便下單喔！
              </div>
            )}
          </div>

          <div className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-4">
            <pre className="select-all whitespace-pre-wrap font-sans text-xs leading-[1.9] text-[var(--ink-main)]">
              {orderResult.summaryText}
            </pre>
          </div>

          {copyStatus === "failed" && (
            <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] p-3 text-xs text-[var(--accent-cny)]">
              您的瀏覽器限制自動複製，請直接長按上方框內訂單文字手動複製後傳給官方 LINE@（{BRAND.lineAtId}）。
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <a
              href={`https://line.me/R/oaMessage/${BRAND.lineAtId}/?${encodeURIComponent(orderResult.oaMessageText)}`}
              target="_blank"
              rel="noreferrer"
              onClick={() => void copySummaryText()}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-6 py-3 text-xs font-bold tracking-[0.12em] text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)]"
            >
              <span>
                {copyStatus === "copied"
                  ? "已複製訂單！請於 LINE@ 直接送出"
                  : "請按此複製訂單回傳官方Line@"}
              </span>
              <IconArrowRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void copySummaryText()}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-5 py-3 text-xs tracking-[0.12em] text-[var(--ink-main)] hover:bg-[var(--bg-band)] cursor-pointer"
            >
              <span>
                {copyStatus === "copied" ? "✓ 已複製文字，可手動貼到 LINE@" : "只複製文字（手動貼到 LINE）"}
              </span>
            </button>
            <Link
              href="/shop"
              onClick={() => {
                setOrderResult(null);
                setCopyStatus("idle");
              }}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-5 py-3 text-xs tracking-[0.12em] text-[var(--ink-main)] hover:border-[var(--ink-main)]"
            >
              <span>繼續逛逛／再下一筆</span>
              <IconArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="pt-2 text-xs leading-relaxed text-[var(--ink-muted)]">
            若不小心關掉此頁或忘記回傳 LINE@，隨時可憑「訂購人姓名 ＋ 下單手機」至{" "}
            <Link href="/track" className="border-b border-[var(--ink-main)] text-[var(--ink-main)]">
              查詢訂單
            </Link>{" "}
            重新一鍵複製補傳，並追蹤製作與寄件進度（不用記訂單編號也能查）。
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-editorial text-base tracking-[0.1em] text-[var(--ink-main)]">
                01 / 訂購人資料
              </h2>
              {profileRestored && (
                <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                  <span>已自動帶入上次訂購資料</span>
                  <button
                    type="button"
                    onClick={handleClearSavedProfile}
                    className="underline text-[var(--ink-main)] hover:text-[var(--accent-cny)] cursor-pointer"
                  >
                    清除改填
                  </button>
                </div>
              )}
            </div>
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
                <label className="block text-xs text-[var(--ink-main)]">LINE 顯示名稱（對單找人用）*</label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={customerLineName}
                  onChange={(e) => setCustomerLineName(e.target.value)}
                  placeholder="請填寫您的 LINE 顯示名稱"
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
              {enabledShippingMethods.map((m) => (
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
                    {isCampaignBatch
                      ? "到貨統一結算"
                      : subtotal >= freeShippingThreshold
                        ? "免運"
                        : `NT$ ${shippingFees[m]}`}
                  </span>
                </label>
              ))}
              {enabledShippingMethods.length === 1 && (
                <p className="pt-1 text-[11px] text-[var(--ink-muted)]">
                  本次開賣僅開放「{SHIPPING_LABELS[enabledShippingMethods[0]]}」取貨。
                </p>
              )}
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

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="block text-xs text-[var(--ink-main)]">縣市 *</label>
                    <select
                      value={city}
                      onChange={(e) => handleCityChange(e.target.value)}
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2.5 text-xs outline-none"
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
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2.5 text-xs outline-none"
                    >
                      {(TW_ADDRESS_DATA[city] ?? []).map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2 sm:col-span-1 space-y-1">
                    <label className="block text-xs text-[var(--ink-main)]">郵遞區號</label>
                    <input
                      type="text"
                      readOnly
                      value={postalCode}
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-band)]/50 px-2.5 py-2.5 text-xs text-[var(--ink-muted)]"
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

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
              <button
                type="button"
                onClick={() => setInvoiceType("two_part")}
                className={`border px-3 py-3 cursor-pointer ${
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
                className={`border px-3 py-3 cursor-pointer ${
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
                    onChange={(e) =>
                      setInvoiceTaxId(e.target.value.normalize("NFKC").replace(/\D/g, ""))
                    }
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
                      <span className="mr-1.5 inline-block border border-[var(--line-soft)] bg-[var(--bg-band)] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)]">
                        {item.status === "preorder" ? "預購" : "現貨"}
                      </span>
                      {item.title} × {item.quantity}
                    </div>
                    {item.customNote && (
                      <div className="text-xs text-[var(--ink-muted)]">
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

            {hasMixedOrder && (
              <div className="border border-[var(--accent-camel)] bg-[var(--bg-band)]/75 p-3 text-xs leading-relaxed text-[var(--ink-main)]">
                混單出貨提醒：本單同時包含<strong>現貨</strong>與<strong>預購</strong>商品，預設待預購到齊後一併寄出；如需先寄現貨，請於 LINE@ 告知協助拆單（拆單運費另計）。
              </div>
            )}

            <dl className="space-y-2 border-t border-[var(--line-soft)] pt-4 text-xs">
              <div className="flex justify-between text-[var(--ink-muted)]">
                <dt>商品小計</dt>
                <dd>NT$ {subtotal.toLocaleString("zh-TW")}</dd>
              </div>
              <div className="flex justify-between text-[var(--ink-muted)]">
                <dt>運費</dt>
                <dd>
                  {isCampaignBatch
                    ? "檔期累單中（到貨統一結算）"
                    : shippingFee === 0
                      ? "滿額免運"
                      : `NT$ ${shippingFee}`}
                </dd>
              </div>
              <div className="flex justify-between border-t border-[var(--line-soft)] pt-3 font-editorial text-base text-[var(--ink-main)]">
                <dt>{isCampaignBatch ? "本筆累計小計" : "應付總額"}</dt>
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
              className="w-full rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] py-3.5 text-xs tracking-[0.18em] text-[var(--bg-canvas)] transition hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "送出訂單中..." : "確認送出訂單"}
            </button>

            <div className="flex items-start gap-2 text-xs text-[var(--ink-muted)]">
              <IconLock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                送出即表示同意{" "}
                <Link href="/guide" target="_blank" className="underline text-[var(--ink-main)]">
                  購物須知
                </Link>
                （客製商品不適用七日鑑賞期、保留庫存 {BRAND.holdHours} 小時；本站不儲存信用卡資料）。
              </span>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}
