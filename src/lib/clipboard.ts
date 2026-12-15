"use client";

/**
 * 支援 IG / Threads / LINE 內建瀏覽器的降級複製工具：
 * 1. 優先使用 navigator.clipboard.writeText
 * 2. 若 WebView 封鎖 Clipboard API，自動降級使用暫時 textarea + document.execCommand("copy")
 * 3. 若仍失敗回傳 false，由呼叫端引導使用者長按手動複製
 */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to execCommand fallback
    }
  }

  if (typeof document === "undefined") return false;

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
