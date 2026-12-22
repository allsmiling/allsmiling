import type { Metadata } from "next";
import { BRAND } from "@/lib/constants";

export const metadata: Metadata = {
  title: "購物須知與隱私權政策",
  description: "兜笑了 All Smiling 運送方式、併單規則、手寫發票、客製手作退換貨說明與隱私權政策。",
};

const SECTIONS = [
  {
    no: "01",
    title: "下單與取貨付款方式",
    items: [
      "7-11 賣貨便（免填住家地址）：下單後將訂單編號複製傳至官方 LINE@（" + BRAND.lineAtId + "），確認後提供賣貨便專屬連結取貨付款。",
      "全家好賣+（免填住家地址）：同樣於 LINE@ 核對訂單後提供賣場連結。",
      "郵寄包裹：結帳時填寫台灣收件地址並選擇付款方式（LINE Pay／街口支付／ATM 轉帳）；請先回報 LINE@ 對單，請勿先行匯款，待確認庫存與金額後將提供帳號／付款連結。",
      "運費與免運活動：7-11 賣貨便、全家好賣+與郵寄運費及當期「滿額免運門檻」皆依賣場購物提籃與結帳頁即時顯示為準。",
      `為避免庫存遭佔用，下單後請於 ${BRAND.holdHours} 小時內至官方 LINE@ 回報完成確認（郵寄單並於對單後 ${BRAND.holdHours} 小時內完成付款）；逾期系統將自動釋放庫存。`,
    ],
  },
  {
    no: "02",
    title: "併單、拆單與訂單修改／取消規則",
    items: [
      "若在同一出貨檔期內重複下單，可於官方 LINE@ 告知單號，由粒沙協助後台併單以節省運費。",
      "訂單若同時包含「現貨」與「預購」商品，預設待預購到齊後一併寄出；如需先寄出現貨，請於 LINE@ 告知協助拆單（拆單運費另計）。",
      "訂單修改與取消：尚未進入製作／繪製前，可於官方 LINE@ 聯繫修改或取消；一旦進入製作或客製繪製階段，恕不接受取消或更改內容。",
    ],
  },
  {
    no: "03",
    title: "手寫發票說明",
    items: [
      BRAND.invoiceNote,
      "如需開立三聯式發票，請於結帳時填寫統一編號與公司抬頭，手寫發票將隨貨附上。",
    ],
  },
  {
    no: "04",
    title: "手作與客製商品退換貨說明",
    items: [
      "依消費者保護法規定，依消費者要求所為之客製化給付（如純手繪指定文字、寵物似顏繪、客製姓名吊飾等）不適用七日鑑賞期退換貨。",
      "一般現貨商品若有寄錯或明顯瑕疵，請於收到包裹後 3 日內拍下開箱照片並私訊官方 LINE@，我們會盡快為您處理。",
      "手作布藝因手工裁切與縫製，每件花色位置略有不同，皆屬獨一無二的手作特色。",
    ],
  },
  {
    no: "05",
    title: "隱私權與個資保護政策",
    items: [
      "個資最小化原則：選擇 7-11 或全家超商取貨時，本站不收集您的住家地址；僅於選擇郵寄配送時收集必要收件地址。",
      "本網站不儲存任何信用卡卡號或金融卡機密資訊。",
      "免登入查詢訂單皆採「訂購人姓名＋手機號碼」雙重核對，並對顯示資訊進行遮罩處理，防止他人窺視。",
    ],
  },
];

export default function GuidePage() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-14 sm:px-8 sm:py-20">
      <header className="border-b border-[var(--line-soft)] pb-8 space-y-3">
        <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
          SHOPPING GUIDE &amp; PRIVACY
        </div>
        <h1 className="font-editorial text-2xl tracking-[0.12em] text-[var(--ink-main)] sm:text-3xl">
          購物須知與隱私權政策
        </h1>
        <p className="text-xs leading-[1.95] text-[var(--ink-muted)]">
          感謝您支持個人手作工作室。下單前請花一分鐘閱讀以下說明，讓每一份作品都能順利送到您手上。
        </p>
      </header>

      <div className="mt-12 space-y-12">
        {SECTIONS.map((sec) => (
          <section key={sec.no} className="space-y-4">
            <div className="flex items-baseline gap-3">
              <span className="font-editorial text-xs tracking-[0.2em] text-[var(--accent-camel)]">
                {sec.no}
              </span>
              <h2 className="font-editorial text-lg tracking-[0.08em] text-[var(--ink-main)]">
                {sec.title}
              </h2>
            </div>
            <ul className="space-y-3 border-l border-[var(--line-soft)] pl-5 text-xs leading-[2] text-[var(--ink-main)]/85">
              {sec.items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
