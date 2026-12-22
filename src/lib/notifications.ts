interface NewOrderNotificationPayload {
  orderNo: string;
  campaignName?: string | null;
  customerName: string;
  customerLineName?: string;
  phoneLast3: string;
  shippingLabel: string;
  totalAmount: number;
  itemsSummary: string[];
}

/**
 * 新訂單通知（嚴格資安：推播與信件內容絕不帶出完整手機號碼或住家地址，僅帶訂購人姓名、LINE 名稱與手機末三碼方便對單）
 * 1. 優先使用官方帳號 LINE Messaging API 推播給阿棠（免費 200 則／月）
 * 2. 若 LINE 額度用完（429）或發送失敗，自動無縫改用 Resend 寄信給阿棠（免費 3,000 封／月）
 */
export async function notifyAdminNewOrder(
  payload: NewOrderNotificationPayload
): Promise<{ channel: "line" | "resend" | "skipped" }> {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://allsmiling.vercel.app").replace(
    /\/$/,
    ""
  );
  const buyerMeta = [
    payload.customerLineName ? `LINE：${payload.customerLineName}` : null,
    payload.phoneLast3 ? `末三碼 ${payload.phoneLast3}` : null,
  ]
    .filter(Boolean)
    .join("／");

  const textBody = [
    payload.campaignName
      ? `【兜笑了官網檔期加單｜${payload.campaignName}】`
      : `【兜笑了官網新訂單】`,
    `單號：${payload.orderNo}`,
    `訂購人：${payload.customerName}${buyerMeta ? `（${buyerMeta}）` : ""}`,
    `預計取貨：${payload.shippingLabel}`,
    `品項：\n${payload.itemsSummary.map((line) => `・${line}`).join("\n")}`,
    payload.campaignName
      ? `本筆小計：NT$ ${payload.totalAmount.toLocaleString("zh-TW")}（檔期累單中，到貨統一結算運費）`
      : `總金額：NT$ ${payload.totalAmount.toLocaleString("zh-TW")}`,
    `手機後台管理：${siteUrl}/admin`,
  ].join("\n");

  const lineToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const lineAdminUserId = process.env.LINE_ADMIN_USER_ID;

  if (lineToken && lineAdminUserId) {
    try {
      const lineRes = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${lineToken}`,
        },
        body: JSON.stringify({
          to: lineAdminUserId,
          messages: [{ type: "text", text: textBody }],
        }),
      });

      if (lineRes.ok) {
        return { channel: "line" };
      }
      // 不記錄任何顧客個資，僅記錄狀態碼供除錯
      console.warn(`[notify] LINE push failed with HTTP ${lineRes.status}, falling back to Resend.`);
    } catch {
      console.warn("[notify] LINE push network error, falling back to Resend.");
    }
  }

  const resendKey = process.env.RESEND_API_KEY;
  const resendAdminEmail = process.env.RESEND_ADMIN_EMAIL;

  if (resendKey && resendAdminEmail) {
    try {
      const emailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from: "All Smiling <onboarding@resend.dev>",
          to: [resendAdminEmail],
          subject: `【兜笑了新訂單】${payload.orderNo}（NT$ ${payload.totalAmount.toLocaleString("zh-TW")}）`,
          text: textBody,
        }),
      });

      if (emailRes.ok) {
        return { channel: "resend" };
      }
      console.warn(`[notify] Resend fallback failed with HTTP ${emailRes.status}.`);
    } catch {
      console.warn("[notify] Resend fallback network error.");
    }
  }

  return { channel: "skipped" };
}
