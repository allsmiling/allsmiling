"use client";

import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  SHIPPING_METHOD_LABELS,
  type OrderRow,
  type OrderStatus,
  type PaymentMethod,
  type ProductRow,
  type ShippingMethod,
  type StoreSettingsRow,
} from "@/types/shop";
import { BRAND } from "@/lib/constants";
import { copyTextWithFallback } from "@/lib/clipboard";
import { TW_ADDRESS_DATA, TW_CITIES } from "@/lib/twAddress";
import { IconClose } from "@/components/Icons";
import { SmilingLoader } from "@/components/SmilingLoader";

interface EditableOrderItem {
  localKey: string;
  id?: string;
  product_id: string | null;
  product_title: string;
  product_status_snapshot: "in_stock" | "preorder";
  unit_price: number;
  quantity: number;
  originalQuantity: number;
  custom_note: string;
}

interface OrderEditDraft {
  orderId: string;
  orderNo: string;
  campaignId: string | null;
  customer_name: string;
  customer_phone: string;
  customer_line_name: string;
  customer_email: string;
  shipping_method: ShippingMethod;
  payment_method: PaymentMethod;
  shipping_postal_code: string;
  shipping_city: string;
  shipping_district: string;
  shipping_address: string;
  invoice_type: "two_part" | "three_part";
  invoice_tax_id: string;
  invoice_title: string;
  customer_note: string;
  shipping_fee: string;
  syncStock: boolean;
  items: EditableOrderItem[];
  removedItems: Array<{ id: string; product_id: string | null; originalQuantity: number }>;
}

interface OrdersManagerProps {
  supabase: SupabaseClient;
  settings: StoreSettingsRow | null;
  showToast: (msg: string) => void;
}

const STATUS_TABS: Array<{ key: "all" | OrderStatus; label: string }> = [
  { key: "all", label: "全部" },
  { key: "pending_confirm", label: "待確認" },
  { key: "confirmed", label: "已對單" },
  { key: "in_production", label: "製作中" },
  { key: "shipped", label: "已出貨" },
  { key: "completed", label: "已完成" },
  { key: "cancelled", label: "已取消" },
];

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildLineTemplate(
  order: OrderRow,
  kind: "confirm" | "producing" | "shipped" | "merged"
): string {
  const itemsText = (order.order_items ?? [])
    .map(
      (i) =>
        `・${i.product_title} × ${i.quantity}${i.custom_note ? `（備註：${i.custom_note}）` : ""}`
    )
    .join("\n");

  const trackUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/track`
      : "https://allsmiling.vercel.app/track";

  if (kind === "confirm") {
    const extra =
      order.shipping_method === "711_myship"
        ? `7-11 賣貨便下單連結：${BRAND.myShipUrl}`
        : order.shipping_method === "fami_good"
          ? "已為您準備全家好賣+專屬賣場連結，稍後傳送給您下單。"
          : `付款方式：${PAYMENT_METHOD_LABELS[order.payment_method]}，完成後請告知後五碼或截圖喔！`;
    return [
      `哈囉 ${order.customer_name} 您好，這裡是兜笑了 All Smiling！`,
      `已收到您的官網訂單（單號：${order.order_no}）：`,
      itemsText,
      `總金額：NT$ ${order.total_amount.toLocaleString("zh-TW")}（${SHIPPING_METHOD_LABELS[order.shipping_method]}）`,
      extra,
      `感謝支持，有任何問題隨時跟我說！`,
    ].join("\n");
  }

  if (kind === "producing") {
    return [
      `哈囉 ${order.customer_name} 您好，訂單 ${order.order_no} 已確認完成，目前進入工作室排程製作中！`,
      `寄出後會再通知您，也可隨時於官網查詢進度：${trackUrl}`,
    ].join("\n");
  }

  if (kind === "shipped") {
    return [
      `哈囉 ${order.customer_name} 您好，您的兜笑了訂單 ${order.order_no} 已經寄出囉！`,
      `配送方式：${SHIPPING_METHOD_LABELS[order.shipping_method]}`,
      order.tracking_number ? `寄件編號：${order.tracking_number}` : "寄件編號已更新於官網查單頁",
      `進度查詢：${trackUrl}`,
      `收到後希望讓您開心地兜笑了，再麻煩留意取件通知喔！`,
    ].join("\n");
  }

  return [
    `哈囉 ${order.customer_name} 您好，已幫您把多筆訂單合併成同一張出貨單（主單號：${order.order_no}）以節省運費！`,
    `合併後品項：\n${itemsText}`,
    `調整後總金額：NT$ ${order.total_amount.toLocaleString("zh-TW")}`,
    `感謝您喜歡兜笑了的作品！`,
  ].join("\n");
}

export function OrdersManager({ supabase, settings, showToast }: OrdersManagerProps) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>("all");
  const [searchText, setSearchText] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [printOrders, setPrintOrders] = useState<OrderRow[]>([]);
  const [batchToolsOpen, setBatchToolsOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<OrderEditDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [lineReplyModal, setLineReplyModal] = useState<{
    order: OrderRow;
    kind: "confirm" | "producing" | "shipped" | "merged";
    kindLabel: string;
    customLink: string;
    text: string;
  } | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<
    Array<Pick<ProductRow, "id" | "title" | "price" | "status" | "stock">>
  >([]);
  const [selectedAddProductId, setSelectedAddProductId] = useState("");

  const loadOrders = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .order("created_at", { ascending: false });

    if (error) {
      showToast(`讀取訂單失敗：${error.message}`);
    } else {
      const list = (data ?? []) as OrderRow[];
      setOrders(list);
      const tDrafts: Record<string, string> = {};
      const nDrafts: Record<string, string> = {};
      for (const o of list) {
        tDrafts[o.id] = o.tracking_number ?? "";
        nDrafts[o.id] = o.admin_note ?? "";
      }
      setTrackingDrafts(tDrafts);
      setNoteDrafts(nDrafts);
    }
    setLoading(false);
  }, [supabase, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOrders();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadOrders]);

  async function updateOrderStatus(order: OrderRow, nextStatus: OrderStatus) {
    if (order.status === "cancelled" || order.status === "expired") {
      showToast("已取消或逾期的訂單庫存已回補，不可直接改回有效狀態");
      return;
    }

    setBusyId(order.id);
    try {
      if (nextStatus === "cancelled" || nextStatus === "expired") {
        if (
          !window.confirm(
            `確定要將訂單 ${order.order_no} 設為「${ORDER_STATUS_LABELS[nextStatus]}」並自動回補商品庫存嗎？`
          )
        ) {
          return;
        }
        const { error } = await supabase.rpc("cancel_order_and_restore_stock", {
          p_order_id: order.id,
          p_new_status: nextStatus,
        });
        if (error) {
          showToast(`取消回補失敗：${error.message}`);
          return;
        }
        showToast(`訂單 ${order.order_no} 已取消並自動回補庫存`);
        await loadOrders();
        return;
      }

      const patch: Partial<OrderRow> = { status: nextStatus };
      if (nextStatus === "completed") {
        patch.completed_at = new Date().toISOString();
      }

      const { error } = await supabase.from("orders").update(patch).eq("id", order.id);
      if (error) {
        showToast(`更新狀態失敗：${error.message}`);
        return;
      }
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o))
      );
      showToast(`訂單 ${order.order_no} 已更新為「${ORDER_STATUS_LABELS[nextStatus]}」`);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteOrderPermanently(order: OrderRow) {
    if (order.status !== "cancelled" && order.status !== "expired") {
      showToast("為防止漏補庫存，請先將訂單狀態改為「已取消」回補庫存後再刪除");
      return;
    }

    if (
      !window.confirm(
        `確定要「永久刪除」訂單 ${order.order_no}（${order.customer_name}）嗎？\n刪除後無法復原（建議僅用於測試單或確認不需留存的廢單）。`
      )
    ) {
      return;
    }

    setBusyId(order.id);
    try {
      const { error } = await supabase.from("orders").delete().eq("id", order.id);
      if (error) {
        showToast(`刪除訂單失敗：${error.message}`);
        return;
      }
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      setSelectedIds((prev) => prev.filter((id) => id !== order.id));
      showToast(`已永久刪除訂單 ${order.order_no}`);
    } finally {
      setBusyId(null);
    }
  }

  async function saveTrackingAndShip(order: OrderRow, markShipped: boolean) {
    const tracking = (trackingDrafts[order.id] ?? "").trim();
    const adminNote = (noteDrafts[order.id] ?? "").trim();

    setBusyId(order.id);
    try {
      const patch: Record<string, unknown> = {
        tracking_number: tracking,
        admin_note: adminNote,
      };
      if (markShipped) {
        patch.status = "shipped";
      }

      const { error } = await supabase.from("orders").update(patch).eq("id", order.id);
      if (error) {
        showToast(`儲存失敗：${error.message}`);
        return;
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                tracking_number: tracking,
                admin_note: adminNote,
                status: markShipped ? "shipped" : o.status,
              }
            : o
        )
      );
      showToast(
        markShipped
          ? `已標記出貨並同步單號（客人查單頁已即時更新）`
          : `已儲存寄件編號與內部備註`
      );
    } finally {
      setBusyId(null);
    }
  }

  const LINE_KIND_LABELS: Record<"confirm" | "producing" | "shipped" | "merged", string> = {
    confirm: "對單／賣貨便",
    producing: "製作中",
    shipped: "已出貨附單號",
    merged: "併單通知",
  };

  function openLineReplyModal(
    order: OrderRow,
    kind: "confirm" | "producing" | "shipped" | "merged"
  ) {
    setLineReplyModal({
      order,
      kind,
      kindLabel: LINE_KIND_LABELS[kind],
      customLink: "",
      text: buildLineTemplate(order, kind),
    });
  }

  function applyCustomLinkToReply(rawLink: string) {
    setLineReplyModal((prev) => {
      if (!prev) return null;
      const trimmed = rawLink.trim();
      const baseText = buildLineTemplate(prev.order, prev.kind);
      if (!trimmed) {
        return { ...prev, customLink: rawLink, text: baseText };
      }
      // 若原模板已有預設賣貨便網址，直接替換成阿棠貼上的專屬連結；否則自動附在訊息中
      if (baseText.includes(BRAND.myShipUrl)) {
        return {
          ...prev,
          customLink: rawLink,
          text: baseText.replace(BRAND.myShipUrl, trimmed),
        };
      }
      const lines = baseText.split("\n");
      const insertAt = Math.max(1, lines.length - 1);
      lines.splice(insertAt, 0, `專屬下單連結：${trimmed}`);
      return { ...prev, customLink: rawLink, text: lines.join("\n") };
    });
  }

  async function confirmCopyEditedLineReply() {
    if (!lineReplyModal) return;
    const ok = await copyTextWithFallback(lineReplyModal.text);
    showToast(
      ok
        ? "已複製編輯後的 LINE 回覆，直接貼給客人即可"
        : "目前瀏覽器限制自動複製，請直接全選框內文字複製"
    );
    if (ok) {
      setLineReplyModal(null);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function openOrderEditor(order: OrderRow) {
    setEditError(null);
    setSelectedAddProductId("");
    const defaultCity = order.shipping_city && TW_ADDRESS_DATA[order.shipping_city]
      ? order.shipping_city
      : "臺北市";
    const distList = TW_ADDRESS_DATA[defaultCity] ?? [];
    const matchedDist = distList.find((d) => d.name === order.shipping_district) ?? distList[0];

    setEditDraft({
      orderId: order.id,
      orderNo: order.order_no,
      campaignId: order.campaign_id ?? null,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      customer_line_name: order.customer_line_name ?? "",
      customer_email: order.customer_email ?? "",
      shipping_method: order.shipping_method,
      payment_method: order.payment_method,
      shipping_postal_code: order.shipping_postal_code ?? matchedDist?.zip ?? "106",
      shipping_city: defaultCity,
      shipping_district: matchedDist?.name ?? "大安區",
      shipping_address: order.shipping_address ?? "",
      invoice_type: order.invoice_type,
      invoice_tax_id: order.invoice_tax_id ?? "",
      invoice_title: order.invoice_title ?? "",
      customer_note: order.customer_note ?? "",
      shipping_fee: String(order.shipping_fee),
      syncStock: true,
      items: (order.order_items ?? []).map((it) => ({
        localKey: it.id,
        id: it.id,
        product_id: it.product_id,
        product_title: it.product_title,
        product_status_snapshot: it.product_status_snapshot,
        unit_price: it.unit_price,
        quantity: it.quantity,
        originalQuantity: it.quantity,
        custom_note: it.custom_note ?? "",
      })),
      removedItems: [],
    });

    if (catalogProducts.length === 0) {
      const { data } = await supabase
        .from("products")
        .select("id, title, price, status, stock")
        .in("status", ["in_stock", "preorder", "sold_out"])
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });
      if (data) {
        setCatalogProducts(
          data as Array<Pick<ProductRow, "id" | "title" | "price" | "status" | "stock">>
        );
      }
    }
  }

  function handleEditShippingChange(nextMethod: ShippingMethod) {
    setEditDraft((prev) => {
      if (!prev) return prev;
      const nextPayment: PaymentMethod =
        nextMethod === "711_myship"
          ? "myship_cod"
          : nextMethod === "fami_good"
            ? "fami_cod"
            : prev.payment_method === "line_pay" ||
                prev.payment_method === "jkopay" ||
                prev.payment_method === "atm"
              ? prev.payment_method
              : "line_pay";
      return {
        ...prev,
        shipping_method: nextMethod,
        payment_method: nextPayment,
      };
    });
  }

  function handleRecalcEditShipping() {
    setEditDraft((prev) => {
      if (!prev) return prev;
      if (prev.campaignId) {
        return { ...prev, shipping_fee: "0" };
      }
      const sub = prev.items.reduce(
        (sum, it) => sum + Math.max(0, it.unit_price) * Math.max(1, it.quantity),
        0
      );
      const freeThreshold = settings?.free_shipping_threshold ?? 1500;
      const baseFee =
        prev.shipping_method === "711_myship"
          ? (settings?.shipping_fee_711 ?? 38)
          : prev.shipping_method === "fami_good"
            ? (settings?.shipping_fee_fami ?? 39)
            : (settings?.shipping_fee_post ?? 80);
      return {
        ...prev,
        shipping_fee: String(sub >= freeThreshold ? 0 : baseFee),
      };
    });
  }

  function handleAddItemToDraft() {
    setEditDraft((prev) => {
      if (!prev) return prev;
      const picked = catalogProducts.find((p) => p.id === selectedAddProductId);
      const nextItem: EditableOrderItem = picked
        ? {
            localKey: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            product_id: picked.id,
            product_title: picked.title,
            product_status_snapshot: picked.status === "preorder" ? "preorder" : "in_stock",
            unit_price: picked.price,
            quantity: 1,
            originalQuantity: 0,
            custom_note: "",
          }
        : {
            localKey: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            product_id: null,
            product_title: "",
            product_status_snapshot: "in_stock",
            unit_price: 0,
            quantity: 1,
            originalQuantity: 0,
            custom_note: "",
          };
      return {
        ...prev,
        items: [...prev.items, nextItem],
      };
    });
    setSelectedAddProductId("");
  }

  function handleRemoveDraftItem(localKey: string) {
    setEditDraft((prev) => {
      if (!prev) return prev;
      const target = prev.items.find((i) => i.localKey === localKey);
      if (!target) return prev;
      return {
        ...prev,
        items: prev.items.filter((i) => i.localKey !== localKey),
        removedItems: target.id
          ? [
              ...prev.removedItems,
              {
                id: target.id,
                product_id: target.product_id,
                originalQuantity: target.originalQuantity,
              },
            ]
          : prev.removedItems,
      };
    });
  }

  async function handleSaveOrderEdit() {
    if (!editDraft) return;
    setEditError(null);

    const name = editDraft.customer_name.trim();
    const halfPhone = editDraft.customer_phone.normalize("NFKC").replace(/\D/g, "");
    const cleanPhone =
      halfPhone.startsWith("8869") && halfPhone.length === 12
        ? `0${halfPhone.slice(3)}`
        : halfPhone;
    const lineName = editDraft.customer_line_name.trim();

    if (!name) {
      setEditError("請填寫訂購人姓名。");
      return;
    }
    if (cleanPhone.length < 9 || cleanPhone.length > 10) {
      setEditError("請填寫正確的台灣手機號碼（9～10 碼數字）。");
      return;
    }
    if (editDraft.shipping_method === "post" && !editDraft.shipping_address.trim()) {
      setEditError("選擇郵寄包裹時，請填寫完整街道地址。");
      return;
    }
    const cleanTaxId = editDraft.invoice_tax_id.normalize("NFKC").replace(/\D/g, "");
    if (editDraft.invoice_type === "three_part") {
      if (!/^\d{8}$/.test(cleanTaxId) || !editDraft.invoice_title.trim()) {
        setEditError("三聯式手寫發票請填寫 8 碼統一編號與公司抬頭。");
        return;
      }
    }
    if (editDraft.items.length === 0) {
      setEditError("訂單至少需保留 1 個品項；若要整筆作廢，請改將訂單狀態切換為「已取消」。");
      return;
    }
    if (editDraft.items.some((i) => !i.product_title.trim() || i.quantity < 1 || i.unit_price < 0)) {
      setEditError("請確認每個品項都有名稱、數量至少為 1，且單價不可小於 0。");
      return;
    }

    const parsedShippingFee = Math.max(0, Number.parseInt(editDraft.shipping_fee, 10) || 0);
    const nextSubtotal = editDraft.items.reduce(
      (sum, it) => sum + Math.floor(it.unit_price) * Math.floor(it.quantity),
      0
    );
    const nextTotal = nextSubtotal + parsedShippingFee;

    setSavingEdit(true);
    try {
      // 1. 刪除已移除的明細
      if (editDraft.removedItems.length > 0) {
        const removeIds = editDraft.removedItems.map((r) => r.id);
        const { error: delErr } = await supabase
          .from("order_items")
          .delete()
          .in("id", removeIds);
        if (delErr) {
          setEditError(`刪除品項失敗：${delErr.message}`);
          return;
        }
      }

      // 2. 更新既有明細 / 新增品項
      for (const item of editDraft.items) {
        if (item.id) {
          const { error: updItemErr } = await supabase
            .from("order_items")
            .update({
              product_title: item.product_title.trim(),
              product_status_snapshot: item.product_status_snapshot,
              unit_price: Math.floor(item.unit_price),
              quantity: Math.floor(item.quantity),
              custom_note: item.custom_note.trim().slice(0, 500),
            })
            .eq("id", item.id);
          if (updItemErr) {
            setEditError(`更新品項「${item.product_title}」失敗：${updItemErr.message}`);
            return;
          }
        } else {
          const { error: insItemErr } = await supabase.from("order_items").insert({
            order_id: editDraft.orderId,
            product_id: item.product_id,
            product_title: item.product_title.trim(),
            product_status_snapshot: item.product_status_snapshot,
            unit_price: Math.floor(item.unit_price),
            quantity: Math.floor(item.quantity),
            custom_note: item.custom_note.trim().slice(0, 500),
          });
          if (insItemErr) {
            setEditError(`新增品項「${item.product_title}」失敗：${insItemErr.message}`);
            return;
          }
        }
      }

      // 3. 若勾選同步更新商品庫存，依各商品數量差額調整庫存
      if (editDraft.syncStock) {
        const deltaByProductId = new Map<string, number>();
        for (const item of editDraft.items) {
          if (!item.product_id) continue;
          const diff = Math.floor(item.quantity) - item.originalQuantity;
          if (diff !== 0) {
            deltaByProductId.set(
              item.product_id,
              (deltaByProductId.get(item.product_id) ?? 0) + diff
            );
          }
        }
        for (const rem of editDraft.removedItems) {
          if (!rem.product_id) continue;
          deltaByProductId.set(
            rem.product_id,
            (deltaByProductId.get(rem.product_id) ?? 0) - rem.originalQuantity
          );
        }

        for (const [prodId, qtyAddedToOrder] of deltaByProductId.entries()) {
          if (qtyAddedToOrder === 0) continue;
          const { data: prodRow } = await supabase
            .from("products")
            .select("stock, status")
            .eq("id", prodId)
            .maybeSingle();
          if (prodRow) {
            const nextStock = Math.max(0, (prodRow.stock as number) - qtyAddedToOrder);
            await supabase.from("products").update({ stock: nextStock }).eq("id", prodId);
          }
        }
      }

      // 4. 更新訂單主表
      const isPost = editDraft.shipping_method === "post";
      const isThreePart = editDraft.invoice_type === "three_part";
      const { error: updOrderErr } = await supabase
        .from("orders")
        .update({
          customer_name: name,
          customer_phone: cleanPhone,
          customer_line_name: lineName,
          customer_email: editDraft.customer_email.trim(),
          shipping_method: editDraft.shipping_method,
          payment_method: editDraft.payment_method,
          shipping_postal_code: isPost ? editDraft.shipping_postal_code : null,
          shipping_city: isPost ? editDraft.shipping_city : null,
          shipping_district: isPost ? editDraft.shipping_district : null,
          shipping_address: isPost ? editDraft.shipping_address.trim() : null,
          invoice_type: editDraft.invoice_type,
          invoice_tax_id: isThreePart ? cleanTaxId : null,
          invoice_title: isThreePart ? editDraft.invoice_title.trim() : null,
          customer_note: editDraft.customer_note.trim().slice(0, 200),
          subtotal: nextSubtotal,
          shipping_fee: parsedShippingFee,
          total_amount: nextTotal,
        })
        .eq("id", editDraft.orderId);

      if (updOrderErr) {
        setEditError(`更新訂單資料失敗：${updOrderErr.message}`);
        return;
      }

      showToast(`訂單 ${editDraft.orderNo} 已手動更新完成（總金額 NT$ ${nextTotal.toLocaleString("zh-TW")}）`);
      setEditDraft(null);
      await loadOrders();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleMergeSelected() {
    if (selectedIds.length < 2) {
      showToast("請至少勾選 2 筆要合併的訂單");
      return;
    }

    const targets = orders.filter((o) => selectedIds.includes(o.id));
    const invalid = targets.find((o) => o.status === "cancelled" || o.status === "expired");
    if (invalid) {
      showToast("已取消或逾期的訂單無法進行併單");
      return;
    }

    // 以最早建立的訂單為主單
    const sorted = [...targets].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    const mainOrder = sorted[0];
    const subOrders = sorted.slice(1);
    const subOrderNos = subOrders.map((o) => o.order_no).join("、");

    if (
      !window.confirm(
        `確定要將 ${subOrderNos} 併入主單 ${mainOrder.order_no}（減免重複運費）嗎？`
      )
    ) {
      return;
    }

    setBusyId(mainOrder.id);
    try {
      const subIds = subOrders.map((o) => o.id);

      // 1. 將副單品項全部移到主單
      const { error: moveErr } = await supabase
        .from("order_items")
        .update({ order_id: mainOrder.id })
        .in("order_id", subIds);

      if (moveErr) {
        showToast(`併單移動品項失敗：${moveErr.message}`);
        return;
      }

      // 2. 重算主單總金額與運費
      const allItems = targets.flatMap((o) => o.order_items ?? []);
      const newSubtotal = allItems.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
      const freeThreshold = settings?.free_shipping_threshold ?? 1500;
      const baseFee =
        mainOrder.shipping_method === "711_myship"
          ? (settings?.shipping_fee_711 ?? 38)
          : mainOrder.shipping_method === "fami_good"
            ? (settings?.shipping_fee_fami ?? 39)
            : (settings?.shipping_fee_post ?? 80);
      const newShipFee = newSubtotal >= freeThreshold ? 0 : baseFee;
      const newTotal = newSubtotal + newShipFee;

      const mergedNote = [mainOrder.admin_note, `已併入：${subOrderNos}`]
        .filter(Boolean)
        .join("｜");

      const { error: updMainErr } = await supabase
        .from("orders")
        .update({
          subtotal: newSubtotal,
          shipping_fee: newShipFee,
          total_amount: newTotal,
          admin_note: mergedNote,
        })
        .eq("id", mainOrder.id);

      if (updMainErr) {
        showToast(`更新主單金額失敗：${updMainErr.message}`);
        return;
      }

      // 3. 副單標記為已併入主單並設 cancelled（不回補庫存，因品項已移入主單）
      for (const sub of subOrders) {
        const subNote = [sub.admin_note, `已併入主單 ${mainOrder.order_no}`]
          .filter(Boolean)
          .join("｜");
        const { error: subErr } = await supabase
          .from("orders")
          .update({
            status: "cancelled",
            merged_into_order_id: mainOrder.id,
            subtotal: 0,
            shipping_fee: 0,
            total_amount: 0,
            admin_note: subNote,
          })
          .eq("id", sub.id);
        if (subErr) {
          showToast(`更新副單 ${sub.order_no} 狀態失敗：${subErr.message}`);
          return;
        }
      }

      setSelectedIds([]);
      showToast(`併單完成！主單 ${mainOrder.order_no} 總金額已更新為 NT$ ${newTotal.toLocaleString("zh-TW")}`);
      await loadOrders();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSplitOrder(order: OrderRow) {
    const items = order.order_items ?? [];
    const inStockItems = items.filter((i) => i.product_status_snapshot === "in_stock");
    const preorderItems = items.filter((i) => i.product_status_snapshot === "preorder");

    if (inStockItems.length === 0 || preorderItems.length === 0) {
      showToast("此訂單未同時包含現貨與預購品項，無須拆單");
      return;
    }

    if (
      !window.confirm(
        `確定將訂單 ${order.order_no} 拆分為「現貨先出（原單）」與「預購子單（${order.order_no}-P）」嗎？`
      )
    ) {
      return;
    }

    setBusyId(order.id);
    try {
      const preSub = preorderItems.reduce((s, i) => s + i.unit_price * i.quantity, 0);
      const stockSub = inStockItems.reduce((s, i) => s + i.unit_price * i.quantity, 0);
      const freeThreshold = settings?.free_shipping_threshold ?? 1500;
      const baseFee =
        order.shipping_method === "711_myship"
          ? (settings?.shipping_fee_711 ?? 38)
          : order.shipping_method === "fami_good"
            ? (settings?.shipping_fee_fami ?? 39)
            : (settings?.shipping_fee_post ?? 80);

      const stockShip = stockSub >= freeThreshold ? 0 : baseFee;
      const preShip = preSub >= freeThreshold ? 0 : baseFee;
      const splitOrderNo = `${order.order_no}-P`;

      // 1. 建立預購子單
      const { data: newOrder, error: createErr } = await supabase
        .from("orders")
        .insert({
          order_no: splitOrderNo,
          status: order.status,
          customer_name: order.customer_name,
          customer_phone: order.customer_phone,
          customer_line_name: order.customer_line_name,
          customer_email: order.customer_email,
          shipping_method: order.shipping_method,
          shipping_postal_code: order.shipping_postal_code,
          shipping_city: order.shipping_city,
          shipping_district: order.shipping_district,
          shipping_address: order.shipping_address,
          payment_method: order.payment_method,
          invoice_type: order.invoice_type,
          invoice_tax_id: order.invoice_tax_id,
          invoice_title: order.invoice_title,
          subtotal: preSub,
          shipping_fee: preShip,
          total_amount: preSub + preShip,
          customer_note: order.customer_note,
          admin_note: `拆自現貨單 ${order.order_no}（預購品項）`,
          split_from_order_id: order.id,
          expires_at: order.expires_at,
        })
        .select("id")
        .single();

      if (createErr || !newOrder) {
        showToast(`拆單建立子單失敗：${createErr?.message ?? "未知錯誤"}`);
        return;
      }

      // 2. 將預購品項移至子單
      const preItemIds = preorderItems.map((i) => i.id);
      const { error: moveSplitErr } = await supabase
        .from("order_items")
        .update({ order_id: newOrder.id })
        .in("id", preItemIds);

      if (moveSplitErr) {
        showToast(`拆單移動預購品項失敗：${moveSplitErr.message}`);
        return;
      }

      // 3. 更新原單金額（僅留現貨）
      const { error: updOrigErr } = await supabase
        .from("orders")
        .update({
          subtotal: stockSub,
          shipping_fee: stockShip,
          total_amount: stockSub + stockShip,
          admin_note: [order.admin_note, `已拆出預購單 ${splitOrderNo}`]
            .filter(Boolean)
            .join("｜"),
        })
        .eq("id", order.id);

      if (updOrigErr) {
        showToast(`更新原單金額失敗：${updOrigErr.message}`);
        return;
      }

      showToast(`拆單完成！已產生預購子單 ${splitOrderNo}`);
      await loadOrders();
    } finally {
      setBusyId(null);
    }
  }

  async function handleReleaseExpired() {
    if (
      !window.confirm(
        "確定要掃描並釋放所有超過 48 小時未回報的待確認訂單，將庫存自動回補嗎？"
      )
    ) {
      return;
    }

    setBusyId("release-expired");
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        showToast("登入逾時，請重新整理後再試");
        return;
      }

      const res = await fetch("/api/admin/release-expired", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const data = (await res.json()) as {
        ok?: boolean;
        releasedCount?: number;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        showToast(data.error ?? "釋放逾期訂單失敗");
        return;
      }

      const count = data.releasedCount ?? 0;
      showToast(
        count > 0
          ? `已釋放 ${count} 筆逾 48h 未回報訂單並回補庫存`
          : "目前沒有逾 48h 未回報的訂單"
      );
      if (count > 0) {
        await loadOrders();
      }
    } finally {
      setBusyId(null);
    }
  }

  const filteredOrders = orders.filter((o) => {
    if (statusFilter !== "all" && o.status !== statusFilter) return false;
    if (!searchText.trim()) return true;
    const q = searchText.trim().toLowerCase();
    return (
      o.order_no.toLowerCase().includes(q) ||
      o.customer_name.toLowerCase().includes(q) ||
      o.customer_phone.includes(q) ||
      o.customer_line_name.toLowerCase().includes(q)
    );
  });

  const selectableFilteredIds = filteredOrders
    .filter((o) => o.status !== "cancelled" && o.status !== "expired")
    .map((o) => o.id);

  const isAllFilteredSelected =
    selectableFilteredIds.length > 0 &&
    selectableFilteredIds.every((id) => selectedIds.includes(id));

  function toggleSelectAllFiltered() {
    if (isAllFilteredSelected) {
      setSelectedIds((prev) => prev.filter((id) => !selectableFilteredIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...selectableFilteredIds])));
    }
  }

  function handleBatchPrintA5() {
    const targets = orders.filter((o) => selectedIds.includes(o.id));
    if (targets.length === 0) {
      showToast("請先勾選或全選要列印的訂單");
      return;
    }
    setPrintOrders(targets);
  }

  function handleExportPrepCsv() {
    const targets =
      selectedIds.length > 0
        ? orders.filter((o) => selectedIds.includes(o.id))
        : filteredOrders.filter((o) => o.status !== "cancelled" && o.status !== "expired");

    if (targets.length === 0) {
      showToast("目前沒有可匯出的訂單");
      return;
    }

    const escapeCsv = (val: string | number) => {
      let s = String(val ?? "");
      // 防止 Excel / Google 試算表公式注入（CSV Injection）
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    // 第一區：商品備貨總數彙總（看包材與製作總數用）
    const summaryMap = new Map<
      string,
      { title: string; status: string; qty: number; orderIds: Set<string> }
    >();
    let grandTotalQty = 0;

    for (const o of targets) {
      for (const item of o.order_items ?? []) {
        const stLabel = item.product_status_snapshot === "preorder" ? "預購" : "現貨";
        const key = `${item.product_title}__${stLabel}`;
        const cur = summaryMap.get(key) ?? {
          title: item.product_title,
          status: stLabel,
          qty: 0,
          orderIds: new Set<string>(),
        };
        cur.qty += item.quantity;
        cur.orderIds.add(o.id);
        grandTotalQty += item.quantity;
        summaryMap.set(key, cur);
      }
    }

    const rows: string[] = [];
    rows.push(["【備貨總數彙總】", `共 ${targets.length} 筆訂單`, `總件數 ${grandTotalQty} 件`].map(escapeCsv).join(","));
    rows.push(["商品名稱", "現貨/預購", "備貨總件數", "涉及訂單數"].map(escapeCsv).join(","));

    Array.from(summaryMap.values())
      .sort((a, b) => b.qty - a.qty)
      .forEach((s) => {
        rows.push([s.title, s.status, s.qty, s.orderIds.size].map(escapeCsv).join(","));
      });

    rows.push("");
    rows.push(["【逐筆訂單備貨明細】"].map(escapeCsv).join(","));
    rows.push(
      ["單號", "訂單狀態", "訂購人", "取貨方式", "商品名稱", "現貨/預購", "數量", "客製備註", "顧客備註"]
        .map(escapeCsv)
        .join(",")
    );

    for (const o of targets) {
      for (const item of o.order_items ?? []) {
        rows.push(
          [
            o.order_no,
            ORDER_STATUS_LABELS[o.status],
            o.customer_name,
            SHIPPING_METHOD_LABELS[o.shipping_method],
            item.product_title,
            item.product_status_snapshot === "preorder" ? "預購" : "現貨",
            item.quantity,
            item.custom_note,
            o.customer_note,
          ]
            .map(escapeCsv)
            .join(",")
        );
      }
    }

    // 加上 UTF-8 BOM 確保 Excel / Numbers / Google 試算表中文不亂碼
    const csvContent = "\uFEFF" + rows.join("\r\n");
    const now = new Date();
    const dateStamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(
      now.getDate()
    ).padStart(2, "0")}`;
    const filename = `兜笑了備貨清單-${dateStamp}.csv`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });

    // iPhone / 行動裝置若支援原生檔案分享，優先使用（可直接「儲存到檔案」或傳至 LINE）
    if (typeof File !== "undefined" && typeof navigator !== "undefined" && navigator.canShare) {
      const csvFile = new File([blob], filename, { type: "text/csv;charset=utf-8;" });
      if (navigator.canShare({ files: [csvFile] })) {
        void navigator
          .share({ files: [csvFile], title: filename })
          .then(() =>
            showToast(`已分享／匯出 ${targets.length} 筆訂單（共 ${grandTotalQty} 件）備貨清單`)
          )
          .catch(() => {
            // 使用者取消分享時靜默忽略
          });
        return;
      }
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    // 延後 10 秒釋放 Blob URL，避免 Safari 下載尚未啟動就被撤銷
    setTimeout(() => URL.revokeObjectURL(url), 10000);

    showToast(`已匯出 ${targets.length} 筆訂單（共 ${grandTotalQty} 件）的備貨清單 CSV`);
  }

  return (
    <div className="space-y-4">
      {/* 搜尋、可收合批次工具列與單行捲動狀態篩選（讓手機首屏直接露出第一筆訂單） */}
      <div className="no-print space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜尋單號、姓名、手機或 LINE 名稱..."
            className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
          />
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setBatchToolsOpen((prev) => !prev)}
              className={`min-h-[38px] border px-3 py-1.5 cursor-pointer ${
                batchToolsOpen || selectedIds.length > 0
                  ? "border-[var(--ink-main)] bg-[var(--accent-butter)] text-[var(--ink-main)]"
                  : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-main)]"
              }`}
            >
              批次工具{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
            </button>
            <button
              type="button"
              onClick={() => void loadOrders()}
              className="min-h-[38px] border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-1.5 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
            >
              重新整理
            </button>
          </div>
        </div>

        {/* 批次工具列：展開或有勾選訂單時顯示 */}
        {(batchToolsOpen || selectedIds.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
            <button
              type="button"
              disabled={selectableFilteredIds.length === 0}
              onClick={toggleSelectAllFiltered}
              className="min-h-[38px] border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3 py-1 text-[var(--ink-main)] hover:bg-[var(--accent-butter)] disabled:opacity-40 cursor-pointer"
            >
              {isAllFilteredSelected
                ? `取消全選（${selectableFilteredIds.length}）`
                : `全選列表（${selectableFilteredIds.length}）`}
            </button>

            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={handleBatchPrintA5}
              className="min-h-[38px] border border-[var(--ink-main)] bg-[var(--ink-main)] px-3.5 py-1 text-[var(--bg-canvas)] hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              批次印 A5{selectedIds.length > 0 ? `（${selectedIds.length} 筆）` : ""}
            </button>

            <button
              type="button"
              onClick={handleExportPrepCsv}
              className="min-h-[38px] border border-[var(--ink-main)] bg-[var(--accent-butter)] px-3.5 py-1 text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] cursor-pointer"
            >
              {selectedIds.length > 0
                ? `匯出備貨 CSV（${selectedIds.length} 筆）`
                : "全選匯出備貨 CSV"}
            </button>

            {selectedIds.length >= 2 && (
              <button
                type="button"
                onClick={() => void handleMergeSelected()}
                className="min-h-[38px] border border-[var(--accent-camel)] bg-[var(--bg-canvas)] px-3.5 py-1 text-[var(--ink-main)] hover:bg-[var(--accent-butter)] cursor-pointer"
              >
                併單省運費（{selectedIds.length} 筆）
              </button>
            )}

            <button
              type="button"
              disabled={busyId === "release-expired"}
              onClick={() => void handleReleaseExpired()}
              className="min-h-[38px] border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-1 text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)] disabled:opacity-50 cursor-pointer"
            >
              釋放逾 48h 未回報
            </button>
          </div>
        )}
      </div>

      {/* 單行橫向捲動狀態篩選（手機不佔 3 行高度） */}
      <div className="no-print flex flex-nowrap gap-1.5 overflow-x-auto pb-1 text-xs">
        {STATUS_TABS.map((tab) => {
          const count =
            tab.key === "all"
              ? orders.length
              : orders.filter((o) => o.status === tab.key).length;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`shrink-0 min-h-[36px] border px-3 py-1 transition cursor-pointer ${
                statusFilter === tab.key
                  ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                  : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-muted)]"
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {/* 外顯快速批次列印列：免展開直接「本頁全選」再批次印 A5 */}
      {!loading && selectableFilteredIds.length > 0 && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs">
          <label className="inline-flex min-h-[36px] items-center gap-2 cursor-pointer text-[var(--ink-main)]">
            <input
              type="checkbox"
              checked={isAllFilteredSelected}
              onChange={toggleSelectAllFiltered}
              className="h-4 w-4 cursor-pointer"
            />
            <span className="font-bold">
              {isAllFilteredSelected
                ? `已全選本頁（${selectableFilteredIds.length} 筆）`
                : `本頁全選（共 ${selectableFilteredIds.length} 筆有效訂單）`}
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (selectedIds.length > 0) {
                  handleBatchPrintA5();
                } else {
                  const targets = orders.filter((o) => selectableFilteredIds.includes(o.id));
                  if (targets.length === 0) return;
                  setSelectedIds(selectableFilteredIds);
                  setPrintOrders(targets);
                }
              }}
              className="min-h-[36px] border border-[var(--ink-main)] bg-[var(--ink-main)] px-3.5 py-1 text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
            >
              {selectedIds.length > 0
                ? `批次印 A5 貨單（${selectedIds.length} 筆）`
                : `全選並印 A5 貨單（${selectableFilteredIds.length} 筆）`}
            </button>
          </div>
        </div>
      )}

      {/* 訂單列表 */}
      <div className="no-print space-y-4">
        {loading ? (
          <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)]">
            <SmilingLoader label="正在整理訂單明細" compact />
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] py-12 text-center text-xs text-[var(--ink-muted)]">
            目前沒有符合條件的訂單。
          </div>
        ) : (
          filteredOrders.map((order) => {
            const items = order.order_items ?? [];
            const itemKindCount = items.length;
            const totalItemQty = items.reduce((sum, i) => sum + i.quantity, 0);
            const hasInStock = items.some((i) => i.product_status_snapshot === "in_stock");
            const hasPreorder = items.some((i) => i.product_status_snapshot === "preorder");
            const canSplit = hasInStock && hasPreorder && order.status !== "cancelled";
            const isSelected = selectedIds.includes(order.id);
            const isBusy = busyId === order.id;

            return (
              <article
                key={order.id}
                className={`border bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4 ${
                  isSelected ? "border-[var(--ink-main)]" : "border-[var(--line-soft)]"
                }`}
              >
                {/* 單頭：勾選併單＋單號＋狀態下拉 */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-soft)] pb-3">
                  <div className="flex items-center gap-1.5">
                    {order.status !== "cancelled" && order.status !== "expired" && (
                      <label className="inline-flex h-10 w-10 -ml-2 items-center justify-center cursor-pointer">
                        <input
                          type="checkbox"
                          aria-label={`選取訂單 ${order.order_no} 準備併單或列印`}
                          checked={isSelected}
                          onChange={() => toggleSelect(order.id)}
                          className="h-5 w-5 cursor-pointer"
                        />
                      </label>
                    )}
                    <div>
                      <div className="font-editorial text-sm tracking-[0.08em] text-[var(--ink-main)]">
                        {order.order_no}
                      </div>
                      <div className="text-[10px] text-[var(--ink-muted)]">
                        {formatDateTime(order.created_at)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === "cancelled" || order.status === "expired" ? (
                      <>
                        <span className="border border-[var(--line-soft)] bg-[var(--bg-band)] px-2.5 py-1 text-xs text-[var(--ink-muted)]">
                          {ORDER_STATUS_LABELS[order.status]}（庫存已回補）
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void deleteOrderPermanently(order)}
                          className="border border-[var(--accent-cny)]/45 bg-[#FAF1F0] px-2.5 py-1 text-xs text-[var(--accent-cny)] hover:bg-[var(--accent-cny)] hover:text-white disabled:opacity-50 cursor-pointer"
                        >
                          永久刪除
                        </button>
                      </>
                    ) : (
                      <select
                        aria-label={`切換 ${order.order_no} 狀態`}
                        disabled={isBusy}
                        value={order.status}
                        onChange={(e) =>
                          void updateOrderStatus(order, e.target.value as OrderStatus)
                        }
                        className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--ink-main)] outline-none"
                      >
                        {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {ORDER_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    )}
                    {order.status !== "cancelled" && order.status !== "expired" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void openOrderEditor(order)}
                        className="border border-[var(--accent-camel)] bg-[var(--accent-butter)]/60 px-2.5 py-1 text-xs text-[var(--ink-main)] hover:bg-[var(--accent-butter)] disabled:opacity-50 cursor-pointer"
                      >
                        手動編輯
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPrintOrders([order])}
                      className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                    >
                      印 A5 貨單
                    </button>
                  </div>
                </div>

                {/* 顧客與物流、發票資訊 */}
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div className="space-y-1">
                    <div className="text-[var(--ink-main)] font-medium">
                      {order.customer_name}　{order.customer_phone}
                    </div>
                    {order.customer_line_name && (
                      <div className="text-[var(--ink-muted)]">
                        LINE 名稱：{order.customer_line_name}
                      </div>
                    )}
                    <div className="text-[var(--ink-muted)]">
                      {SHIPPING_METHOD_LABELS[order.shipping_method]}・
                      {PAYMENT_METHOD_LABELS[order.payment_method]}
                    </div>
                    {order.shipping_method === "post" && order.shipping_address && (
                      <div className="text-[var(--ink-main)]">
                        地址：{order.shipping_postal_code} {order.shipping_city}
                        {order.shipping_district}
                        {order.shipping_address}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 sm:text-right">
                    <div className="font-editorial text-base text-[var(--ink-main)]">
                      總計 NT$ {order.total_amount.toLocaleString("zh-TW")}
                    </div>
                    <div className="inline-block border border-[var(--ink-main)]/25 bg-[var(--accent-butter)]/55 px-2 py-0.5 text-xs font-bold text-[var(--ink-main)]">
                      共 {itemKindCount} 款 ＝ 總計 {totalItemQty} 件（張）
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      小計 {order.subtotal.toLocaleString("zh-TW")} ＋ 運費 {order.shipping_fee}
                    </div>
                    <div className="text-[11px] text-[var(--ink-main)]">
                      發票：
                      {order.invoice_type === "three_part"
                        ? `三聯手寫（統編 ${order.invoice_tax_id}／${order.invoice_title}）`
                        : "二聯手寫發票"}
                    </div>
                  </div>
                </div>

                {/* 商品明細 */}
                <div className="border-y border-[var(--line-soft)]/70 py-2.5 space-y-1.5 text-xs">
                  {items.map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="mr-1.5 inline-block border border-[var(--line-soft)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                          {item.product_status_snapshot === "preorder" ? "預購" : "現貨"}
                        </span>
                        <span className="text-[var(--ink-main)]">
                          {item.product_title} × {item.quantity}
                        </span>
                        {item.custom_note && (
                          <div className="mt-0.5 pl-1 text-[11px] text-[var(--accent-camel)]">
                            客製備註：{item.custom_note}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 text-[var(--ink-muted)]">
                        NT$ {(item.unit_price * item.quantity).toLocaleString("zh-TW")}
                      </span>
                    </div>
                  ))}
                  {order.customer_note && (
                    <div className="pt-1.5 text-[11px] text-[var(--ink-muted)]">
                      顧客備註：{order.customer_note}
                    </div>
                  )}
                </div>

                {/* 寄件編號與內部備註（填完即時同步前台 /track） */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    value={trackingDrafts[order.id] ?? ""}
                    onChange={(e) =>
                      setTrackingDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                    }
                    placeholder="填入超商／郵局寄件編號（同步查單頁）"
                    className="sm:col-span-5 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs outline-none focus:border-[var(--accent-camel)]"
                  />
                  <input
                    type="text"
                    value={noteDrafts[order.id] ?? ""}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                    }
                    placeholder="阿棠內部備註（客人看不到）"
                    className="sm:col-span-4 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs outline-none focus:border-[var(--accent-camel)]"
                  />
                  <div className="sm:col-span-3 flex gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void saveTrackingAndShip(order, false)}
                      className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-canvas)] py-1.5 text-[11px] text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                    >
                      存單號
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void saveTrackingAndShip(order, true)}
                      className="flex-1 border border-[var(--ink-main)] bg-[var(--ink-main)] py-1.5 text-[11px] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
                    >
                      標記出貨
                    </button>
                  </div>
                </div>

                {/* 編輯並複製階段 LINE 回覆模板 ＋ 現貨預購拆單 */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  <span className="text-[var(--ink-muted)] mr-1">LINE 回覆（可編輯）：</span>
                  <button
                    type="button"
                    onClick={() => openLineReplyModal(order, "confirm")}
                    className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                  >
                    對單／賣貨便
                  </button>
                  <button
                    type="button"
                    onClick={() => openLineReplyModal(order, "producing")}
                    className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                  >
                    製作中
                  </button>
                  <button
                    type="button"
                    onClick={() => openLineReplyModal(order, "shipped")}
                    className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                  >
                    已出貨附單號
                  </button>
                  <button
                    type="button"
                    onClick={() => openLineReplyModal(order, "merged")}
                    className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                  >
                    併單通知
                  </button>

                  {canSplit && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSplitOrder(order)}
                      className="ml-auto border border-[var(--accent-camel)] bg-[var(--accent-butter)]/60 px-2.5 py-1 text-[var(--ink-main)] hover:bg-[var(--accent-butter)] cursor-pointer"
                    >
                      現貨／預購一鍵拆單
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* 編輯並複製 LINE 回覆視窗（可貼入專屬賣貨便連結或微調文字） */}
      {lineReplyModal && (
        <div
          className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLineReplyModal(null);
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-3">
              <div>
                <div className="text-[10px] tracking-[0.2em] text-[var(--accent-camel)] uppercase">
                  LINE REPLY TEMPLATE
                </div>
                <h3 className="font-editorial text-base tracking-[0.08em] text-[var(--ink-main)]">
                  編輯 LINE 回覆（{lineReplyModal.kindLabel}・{lineReplyModal.order.customer_name}）
                </h3>
              </div>
              <button
                type="button"
                aria-label="關閉視窗"
                onClick={() => setLineReplyModal(null)}
                className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
              >
                <IconClose className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="block font-bold text-[var(--ink-main)]">
                貼上專屬賣貨便／付款連結（選填，貼上自動帶入下方內文）
              </label>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={lineReplyModal.customLink}
                  onChange={(e) => applyCustomLinkToReply(e.target.value)}
                  placeholder="https://myship.7-11.com.tw/..."
                  className="flex-1 min-w-0 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                />
                <button
                  type="button"
                  onClick={() => applyCustomLinkToReply(BRAND.myShipUrl)}
                  className="shrink-0 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-2 text-[11px] text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                >
                  預設賣場
                </button>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <label className="block font-bold text-[var(--ink-main)]">
                回覆內容（可直接手動修改任何文字）
              </label>
              <textarea
                rows={9}
                value={lineReplyModal.text}
                onChange={(e) =>
                  setLineReplyModal({ ...lineReplyModal, text: e.target.value })
                }
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] p-3 text-xs leading-[1.85] text-[var(--ink-main)] outline-none focus:border-[var(--accent-camel)]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--line-soft)] pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-xs">
              <button
                type="button"
                onClick={() => setLineReplyModal(null)}
                className="min-h-[42px] border border-[var(--line-soft)] px-4 py-2 text-[var(--ink-muted)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void confirmCopyEditedLineReply()}
                className="min-h-[42px] rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] px-6 py-2 font-bold tracking-[0.12em] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
              >
                一鍵複製（已編輯文字）
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 手動編輯訂單視窗 */}
      {editDraft && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-5"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingEdit) setEditDraft(null);
          }}
        >
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-3">
              <div>
                <div className="text-[10px] tracking-[0.2em] text-[var(--accent-camel)] uppercase">
                  EDIT ORDER
                </div>
                <h3 className="font-editorial text-base tracking-[0.08em] text-[var(--ink-main)]">
                  手動編輯訂單：{editDraft.orderNo}
                </h3>
              </div>
              <button
                type="button"
                aria-label="關閉編輯視窗"
                disabled={savingEdit}
                onClick={() => setEditDraft(null)}
                className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
              >
                <IconClose className="h-5 w-5" />
              </button>
            </div>

            {/* 1. 訂購人與取貨資料 */}
            <div className="space-y-3 border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 text-xs">
              <div className="font-bold text-[var(--ink-main)]">訂購人與取貨資料</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--ink-muted)]">訂購人姓名 *</label>
                  <input
                    type="text"
                    value={editDraft.customer_name}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, customer_name: e.target.value })
                    }
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--ink-muted)]">手機號碼 *</label>
                  <input
                    type="tel"
                    value={editDraft.customer_phone}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, customer_phone: e.target.value })
                    }
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--ink-muted)]">LINE 顯示名稱</label>
                  <input
                    type="text"
                    value={editDraft.customer_line_name}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, customer_line_name: e.target.value })
                    }
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--ink-muted)]">取貨方式</label>
                  <select
                    value={editDraft.shipping_method}
                    onChange={(e) => handleEditShippingChange(e.target.value as ShippingMethod)}
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                  >
                    <option value="711_myship">7-11 賣貨便</option>
                    <option value="fami_good">全家好賣+</option>
                    <option value="post">郵寄包裹</option>
                  </select>
                </div>
              </div>

              {editDraft.shipping_method === "post" && (
                <div className="space-y-2.5 border-t border-[var(--line-soft)] pt-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label className="block text-[11px] text-[var(--ink-muted)]">郵寄付款方式</label>
                      <select
                        value={editDraft.payment_method}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            payment_method: e.target.value as PaymentMethod,
                          })
                        }
                        className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                      >
                        <option value="line_pay">LINE Pay</option>
                        <option value="jkopay">街口支付</option>
                        <option value="atm">ATM 轉帳</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] text-[var(--ink-muted)]">縣市</label>
                      <select
                        value={editDraft.shipping_city}
                        onChange={(e) => {
                          const nextCity = e.target.value;
                          const list = TW_ADDRESS_DATA[nextCity] ?? [];
                          setEditDraft({
                            ...editDraft,
                            shipping_city: nextCity,
                            shipping_district: list[0]?.name ?? "",
                            shipping_postal_code: list[0]?.zip ?? "",
                          });
                        }}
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
                      <label className="block text-[11px] text-[var(--ink-muted)]">鄉鎮市區</label>
                      <select
                        value={editDraft.shipping_district}
                        onChange={(e) => {
                          const nextDist = e.target.value;
                          const found = (TW_ADDRESS_DATA[editDraft.shipping_city] ?? []).find(
                            (d) => d.name === nextDist
                          );
                          setEditDraft({
                            ...editDraft,
                            shipping_district: nextDist,
                            shipping_postal_code: found?.zip ?? editDraft.shipping_postal_code,
                          });
                        }}
                        className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                      >
                        {(TW_ADDRESS_DATA[editDraft.shipping_city] ?? []).map((d) => (
                          <option key={d.name} value={d.name}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-[var(--ink-muted)]">詳細地址 *</label>
                    <input
                      type="text"
                      value={editDraft.shipping_address}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, shipping_address: e.target.value })
                      }
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--line-soft)] pt-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--ink-muted)]">發票種類</label>
                  <select
                    value={editDraft.invoice_type}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        invoice_type: e.target.value as "two_part" | "three_part",
                      })
                    }
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                  >
                    <option value="two_part">二聯手寫發票</option>
                    <option value="three_part">三聯手寫發票</option>
                  </select>
                </div>
                {editDraft.invoice_type === "three_part" && (
                  <>
                    <div className="space-y-1">
                      <label className="block text-[11px] text-[var(--ink-muted)]">統一編號 *</label>
                      <input
                        type="text"
                        maxLength={8}
                        value={editDraft.invoice_tax_id}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            invoice_tax_id: e.target.value.normalize("NFKC").replace(/\D/g, ""),
                          })
                        }
                        className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] text-[var(--ink-muted)]">公司抬頭 *</label>
                      <input
                        type="text"
                        value={editDraft.invoice_title}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, invoice_title: e.target.value })
                        }
                        className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--ink-muted)]">顧客訂單備註</label>
                <input
                  type="text"
                  maxLength={200}
                  value={editDraft.customer_note}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, customer_note: e.target.value })
                  }
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                />
              </div>
            </div>

            {/* 2. 商品明細編輯 */}
            <div className="space-y-3 border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[var(--ink-main)]">
                  訂購品項明細（{editDraft.items.length} 項）
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editDraft.syncStock}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, syncStock: e.target.checked })
                    }
                  />
                  <span>依數量差額同步增減商品庫存</span>
                </label>
              </div>

              <div className="space-y-3">
                {editDraft.items.map((item, idx) => (
                  <div
                    key={item.localKey}
                    className="space-y-2 border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[var(--accent-camel)]">
                        品項 #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraftItem(item.localKey)}
                        className="text-[11px] text-[var(--accent-cny)] underline cursor-pointer"
                      >
                        刪除此項
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-6 space-y-1">
                        <label className="block text-[10px] text-[var(--ink-muted)]">商品名稱</label>
                        <input
                          type="text"
                          value={item.product_title}
                          onChange={(e) =>
                            setEditDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    items: prev.items.map((it) =>
                                      it.localKey === item.localKey
                                        ? { ...it, product_title: e.target.value }
                                        : it
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3 space-y-1">
                        <label className="block text-[10px] text-[var(--ink-muted)]">單價 (NT$)</label>
                        <input
                          type="number"
                          min={0}
                          value={item.unit_price}
                          onChange={(e) =>
                            setEditDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    items: prev.items.map((it) =>
                                      it.localKey === item.localKey
                                        ? {
                                            ...it,
                                            unit_price: Math.max(
                                              0,
                                              Number.parseInt(e.target.value, 10) || 0
                                            ),
                                          }
                                        : it
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
                        />
                      </div>
                      <div className="sm:col-span-3 space-y-1">
                        <label className="block text-[10px] text-[var(--ink-muted)]">數量</label>
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) =>
                            setEditDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    items: prev.items.map((it) =>
                                      it.localKey === item.localKey
                                        ? {
                                            ...it,
                                            quantity: Math.max(
                                              1,
                                              Number.parseInt(e.target.value, 10) || 1
                                            ),
                                          }
                                        : it
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[10px] text-[var(--ink-muted)]">
                        客製化備註（可手動修改姓氏／內容）
                      </label>
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={item.custom_note}
                        onChange={(e) =>
                          setEditDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  items: prev.items.map((it) =>
                                    it.localKey === item.localKey
                                      ? { ...it, custom_note: e.target.value }
                                      : it
                                  ),
                                }
                              : prev
                          )
                        }
                        placeholder="無客製備註可留空"
                        className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* 新增品項工具列 */}
              <div className="flex flex-col gap-2 border-t border-[var(--line-soft)] pt-3 sm:flex-row sm:items-center">
                <select
                  value={selectedAddProductId}
                  onChange={(e) => setSelectedAddProductId(e.target.value)}
                  className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs outline-none"
                >
                  <option value="">＋ 選擇既有商品加入（或留空新增自訂項目）</option>
                  {catalogProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}（NT$ {p.price}｜庫存 {p.stock}）
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddItemToDraft}
                  className="shrink-0 border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs text-[var(--ink-main)] hover:bg-[var(--accent-butter)] cursor-pointer"
                >
                  ＋ 加入品項
                </button>
              </div>
            </div>

            {/* 3. 金額與運費結算 */}
            <div className="space-y-2 border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--ink-muted)]">重算商品小計</span>
                <span className="font-medium text-[var(--ink-main)]">
                  NT${" "}
                  {editDraft.items
                    .reduce((s, i) => s + i.unit_price * i.quantity, 0)
                    .toLocaleString("zh-TW")}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[var(--ink-muted)]">運費 (NT$)</span>
                  <button
                    type="button"
                    onClick={handleRecalcEditShipping}
                    className="underline text-[11px] text-[var(--accent-camel)] cursor-pointer"
                  >
                    依滿額規則自動重算
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  value={editDraft.shipping_fee}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, shipping_fee: e.target.value })
                  }
                  className="w-24 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-right text-xs outline-none"
                />
              </div>
              <div className="flex items-center justify-between border-t border-[var(--line-soft)] pt-2 font-editorial text-base text-[var(--ink-main)]">
                <span>更新後應付總額</span>
                <span>
                  NT${" "}
                  {(
                    editDraft.items.reduce((s, i) => s + i.unit_price * i.quantity, 0) +
                    Math.max(0, Number.parseInt(editDraft.shipping_fee, 10) || 0)
                  ).toLocaleString("zh-TW")}
                </span>
              </div>
            </div>

            {editError && (
              <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-3.5 py-2.5 text-xs text-[var(--accent-cny)]">
                {editError}
              </div>
            )}

            <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-[var(--line-soft)] bg-[var(--bg-canvas)] pt-3 text-xs">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditDraft(null)}
                className="min-h-[40px] border border-[var(--line-soft)] px-4 py-2 text-[var(--ink-muted)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void handleSaveOrderEdit()}
                className="min-h-[40px] rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] px-6 py-2 tracking-[0.12em] text-[var(--bg-canvas)] disabled:opacity-50 cursor-pointer"
              >
                {savingEdit ? "儲存中..." : "儲存訂單變更"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* A5 個人工作室出貨單列印視窗（支援單筆與全選批次連續分頁列印） */}
      {printOrders.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 print:static print:block print:bg-white print:p-0">
          <div className="max-h-[92dvh] w-full max-w-[148mm] overflow-y-auto border border-[var(--line-soft)] bg-white p-6 text-[var(--ink-main)] shadow-xl print:max-h-none print:max-w-none print:overflow-visible print:border-0 print:p-0 print:shadow-none space-y-6">
            <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-[var(--line-soft)] bg-white pb-3">
              <span className="text-xs tracking-[0.1em] text-[var(--ink-muted)]">
                A5 工作室出貨單預覽（共 {printOrders.length} 張，列印時自動一單一頁）
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-full bg-[var(--ink-main)] px-4 py-1.5 text-xs text-white cursor-pointer"
                >
                  列印全部（{printOrders.length} 張）
                </button>
                <button
                  type="button"
                  aria-label="關閉預覽"
                  onClick={() => setPrintOrders([])}
                  className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
                >
                  <IconClose className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 實際列印區域：每筆訂單一張 A5 獨立分頁 */}
            {printOrders.map((slipOrder, slipIdx) => (
              <div
                key={slipOrder.id}
                className={`space-y-4 text-xs ${
                  slipIdx < printOrders.length - 1
                    ? "border-b-2 border-dashed border-neutral-300 pb-8 print:border-0 print:pb-0 print:[break-after:page]"
                    : ""
                }`}
              >
                <div className="flex items-baseline justify-between border-b border-black pb-2.5">
                  <div>
                    <div className="font-editorial text-lg tracking-[0.14em]">
                      {BRAND.nameZh} {BRAND.nameEn}
                    </div>
                    <div className="text-[10px] tracking-[0.18em] text-neutral-500">
                      HANDMADE STUDIO PACKING SLIP
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-sm font-semibold">{slipOrder.order_no}</div>
                    <div className="text-[10px] text-neutral-500">
                      {formatDateTime(slipOrder.created_at)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-b border-neutral-300 pb-3">
                  <div className="space-y-1">
                    <div className="text-[10px] text-neutral-500">收件人資訊</div>
                    <div className="font-medium">{slipOrder.customer_name}</div>
                    <div>{slipOrder.customer_phone}</div>
                    {slipOrder.customer_line_name && (
                      <div>LINE：{slipOrder.customer_line_name}</div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="text-[10px] text-neutral-500">配送與發票</div>
                    <div>
                      {SHIPPING_METHOD_LABELS[slipOrder.shipping_method]}（
                      {PAYMENT_METHOD_LABELS[slipOrder.payment_method]}）
                    </div>
                    {slipOrder.shipping_method === "post" && slipOrder.shipping_address && (
                      <div>
                        {slipOrder.shipping_postal_code} {slipOrder.shipping_city}
                        {slipOrder.shipping_district}
                        {slipOrder.shipping_address}
                      </div>
                    )}
                    <div className="font-medium">
                      發票：
                      {slipOrder.invoice_type === "three_part"
                        ? `三聯手寫（統編 ${slipOrder.invoice_tax_id}／${slipOrder.invoice_title}）`
                        : "二聯手寫發票"}
                    </div>
                  </div>
                </div>

                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-black text-left text-[11px]">
                      <th className="py-1.5 w-7 text-center">揀</th>
                      <th className="py-1.5">品項與備註</th>
                      <th className="py-1.5 text-center w-12">數量</th>
                      <th className="py-1.5 text-right w-20">小計</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200">
                    {(slipOrder.order_items ?? []).map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 text-center align-top">
                          <span className="inline-block h-3.5 w-3.5 border border-black" />
                        </td>
                        <td className="py-2 pr-2">
                          <div>
                            <span className="mr-1 text-[10px] text-neutral-600">
                              [{item.product_status_snapshot === "preorder" ? "預購" : "現貨"}]
                            </span>
                            {item.product_title}
                          </div>
                          {item.custom_note && (
                            <div className="text-[10px] text-neutral-700">
                              客製備註：{item.custom_note}
                            </div>
                          )}
                        </td>
                        <td className="py-2 text-center font-semibold">{item.quantity}</td>
                        <td className="py-2 text-right">
                          NT$ {(item.unit_price * item.quantity).toLocaleString("zh-TW")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="flex items-end justify-between border-t border-black pt-2.5">
                  <div className="text-xs font-semibold">
                    總件數：共{" "}
                    {(slipOrder.order_items ?? []).reduce((s, i) => s + i.quantity, 0)} 件
                  </div>
                  <div className="w-44 space-y-1 text-right">
                    <div className="flex justify-between text-[11px] text-neutral-600">
                      <span>商品小計</span>
                      <span>NT$ {slipOrder.subtotal.toLocaleString("zh-TW")}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-neutral-600">
                      <span>運費</span>
                      <span>NT$ {slipOrder.shipping_fee}</span>
                    </div>
                    <div className="flex justify-between font-editorial text-sm font-semibold pt-1 border-t border-neutral-300">
                      <span>總金額</span>
                      <span>NT$ {slipOrder.total_amount.toLocaleString("zh-TW")}</span>
                    </div>
                  </div>
                </div>

                {/* 手寫發票隨貨附醒目確認欄 */}
                <div className="flex items-start gap-2 border border-black p-2.5 text-[11px]">
                  <span className="mt-0.5 inline-block h-3.5 w-3.5 shrink-0 border border-black" />
                  <div>
                    <span className="font-bold">已開立並隨貨附手寫發票：</span>
                    {slipOrder.invoice_type === "three_part"
                      ? `三聯式（統編 ${slipOrder.invoice_tax_id}／抬頭 ${slipOrder.invoice_title}）`
                      : "二聯式手寫發票"}
                  </div>
                </div>

                {slipOrder.customer_note && (
                  <div className="border border-neutral-300 p-2.5 text-[11px]">
                    顧客備註：{slipOrder.customer_note}
                  </div>
                )}

                <div className="pt-4 text-center text-[11px] text-neutral-600 border-t border-dashed border-neutral-300">
                  謝謝您支持兜笑了 All Smiling，願您天天開心，天天兜笑著！｜官方 LINE@：{BRAND.lineAtId}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
