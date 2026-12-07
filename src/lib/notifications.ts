interface NewOrderNotificationPayload {
  orderNo: string;
  shippingLabel: string;
  totalAmount: number;
  itemsSummary: string[];
}

/**
 * 新訂單通知（嚴格資安：推播與信件內容絕不帶出顧客手機號碼或住家地址）
 * 1. 優先使用官方帳號 LINE Messaging API 推播給阿棠（免費 200 則／月）
 * 2. 若 LINE 額度用完（429）或發送失敗，自動無縫改用 Resend 寄信給阿棠（免費 3,000 封／月）
 */
export async function notifyAdminNewOrder(
  payload: NewOrderNotificationPayload
): Promise<{ channel: "line" | "resend" | "skipped" }> {
  const textBody = [
    `【兜笑了官網新訂單】`,
    `單號：${payload.orderNo}`,
    `取貨方式：${payload.shippingLabel}`,
    `品項：\n${payload.itemsSummary.map((line) => `・${line}`).join("\n")}`,
    `總金額：NT$ ${payload.totalAmount.toLocaleString("zh-TW")}`,
    `請至手機後台檢視完整訂單與顧客資訊。`,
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
