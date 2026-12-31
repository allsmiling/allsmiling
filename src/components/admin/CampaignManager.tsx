"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CAMPAIGN_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  SHIPPING_METHOD_LABELS,
  type CampaignRow,
  type CampaignStatus,
  type OrderRow,
  type StoreSettingsRow,
} from "@/types/shop";
import { BRAND } from "@/lib/constants";
import { copyTextWithFallback } from "@/lib/clipboard";
import { IconClose } from "@/components/Icons";
import { SmilingLoader } from "@/components/SmilingLoader";

interface CampaignManagerProps {
  supabase: SupabaseClient;
  campaigns: CampaignRow[];
  settings: StoreSettingsRow | null;
  onCampaignsChanged: () => Promise<void>;
  showToast: (msg: string) => void;
}

interface SettledBuyerGroup {
  phone: string;
  name: string;
  lineName: string;
  orders: OrderRow[];
  latestOrder: OrderRow;
  orderNos: string[];
  campaignNames: string[];
  hasPendingConfirm: boolean;
  allShippedOrDone: boolean;
  mergedItems: Array<{
    title: string;
    status: "in_stock" | "preorder";
    unitPrice: number;
    quantity: number;
    customNote: string;
  }>;
  totalQty: number;
  combinedSubtotal: number;
  finalShippingFee: number;
  finalTotal: number;
}

export function CampaignManager({
  supabase,
  campaigns,
  settings,
  onCampaignsChanged,
  showToast,
}: CampaignManagerProps) {
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    campaigns[0]?.id ?? ""
  );
  const [extraCampaignIds, setExtraCampaignIds] = useState<string[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [onlyConfirmedForPrint, setOnlyConfirmedForPrint] = useState(false);
  const [selectedBuyerPhones, setSelectedBuyerPhones] = useState<string[]>([]);
  const [trackingByPhone, setTrackingByPhone] = useState<Record<string, string>>({});
  const [printGroups, setPrintGroups] = useState<SettledBuyerGroup[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // 新增檔期表單
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCutoff, setNewCutoff] = useState("");
  const [newShip, setNewShip] = useState("");
  const [newNotice, setNewNotice] = useState(
    "本檔期開放持續加單，同手機號碼下單將自動累計，結單到貨後統一結算運費與免運。"
  );

  // 編輯檔期文字表單
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editCutoff, setEditCutoff] = useState("");
  const [editShip, setEditShip] = useState("");
  const [editNotice, setEditNotice] = useState("");

  useEffect(() => {
    if (!selectedCampaignId && campaigns[0]) {
      setSelectedCampaignId(campaigns[0].id);
    }
  }, [campaigns, selectedCampaignId]);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) ?? null,
    [campaigns, selectedCampaignId]
  );

  // 實際參與歸戶合併的所有檔期（主檔期 ＋ 額外勾選要一起合併的檔期）
  const effectiveCampaignIds = useMemo(() => {
    const validIds = new Set(campaigns.map((c) => c.id));
    const list = [selectedCampaignId, ...extraCampaignIds].filter(
      (id) => Boolean(id) && validIds.has(id)
    );
    return Array.from(new Set(list));
  }, [campaigns, selectedCampaignId, extraCampaignIds]);

  const campaignNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of campaigns) m.set(c.id, c.name);
    return m;
  }, [campaigns]);

  const combinedCampaignLabel = useMemo(
    () =>
      effectiveCampaignIds
        .map((id) => campaignNameMap.get(id))
        .filter(Boolean)
        .join(" ＋ "),
    [effectiveCampaignIds, campaignNameMap]
  );

  function toggleExtraCampaign(id: string) {
    if (id === selectedCampaignId) return;
    setExtraCampaignIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    setSelectedBuyerPhones([]);
  }

  const loadCampaignOrders = useCallback(async () => {
    if (effectiveCampaignIds.length === 0) {
      setOrders([]);
      return;
    }
    setLoadingOrders(true);
    const { data, error } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .in("campaign_id", effectiveCampaignIds)
      .not("status", "in", "(cancelled,expired)")
      .order("created_at", { ascending: true });

    if (error) {
      showToast(`讀取檔期訂單失敗：${error.message}`);
    } else {
      const list = (data ?? []) as OrderRow[];
      setOrders(list);
      const tMap: Record<string, string> = {};
      for (const o of list) {
        if (o.tracking_number) tMap[o.customer_phone] = o.tracking_number;
      }
      setTrackingByPhone(tMap);
    }
    setLoadingOrders(false);
  }, [supabase, effectiveCampaignIds, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCampaignOrders();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadCampaignOrders]);

  // 1. 送印總表（可選是否排除尚未 LINE 確認的幽靈單）
  const printTotals = useMemo(() => {
    const map = new Map<string, { title: string; qty: number; buyerPhones: Set<string> }>();
    for (const o of orders) {
      if (onlyConfirmedForPrint && o.status === "pending_confirm") continue;
      for (const item of o.order_items ?? []) {
        const cur = map.get(item.product_title) ?? {
          title: item.product_title,
          qty: 0,
          buyerPhones: new Set<string>(),
        };
        cur.qty += item.quantity;
        cur.buyerPhones.add(o.customer_phone);
        map.set(item.product_title, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty);
  }, [orders, onlyConfirmedForPrint]);

  // 2. 同檔期同手機自動歸戶結單總表（0 次手動併單）
  const buyerGroups = useMemo<SettledBuyerGroup[]>(() => {
    const grouped = new Map<string, OrderRow[]>();
    for (const o of orders) {
      const key = o.customer_phone || o.customer_name;
      const arr = grouped.get(key) ?? [];
      arr.push(o);
      grouped.set(key, arr);
    }

    const freeThreshold = settings?.free_shipping_threshold ?? 1500;
    const result: SettledBuyerGroup[] = [];

    for (const [phone, list] of grouped.entries()) {
      const latestOrder = list[list.length - 1];
      const itemMap = new Map<
        string,
        {
          title: string;
          status: "in_stock" | "preorder";
          unitPrice: number;
          quantity: number;
          customNote: string;
        }
      >();
      let combinedSubtotal = 0;
      let totalQty = 0;

      for (const o of list) {
        for (const it of o.order_items ?? []) {
          const key = `${it.product_title}__${it.unit_price}__${it.custom_note}__${it.product_status_snapshot}`;
          const prev = itemMap.get(key) ?? {
            title: it.product_title,
            status: it.product_status_snapshot,
            unitPrice: it.unit_price,
            quantity: 0,
            customNote: it.custom_note,
          };
          prev.quantity += it.quantity;
          itemMap.set(key, prev);
          combinedSubtotal += it.unit_price * it.quantity;
          totalQty += it.quantity;
        }
      }

      const baseShip =
        latestOrder.shipping_method === "711_myship"
          ? (settings?.shipping_fee_711 ?? 38)
          : latestOrder.shipping_method === "fami_good"
            ? (settings?.shipping_fee_fami ?? 39)
            : (settings?.shipping_fee_post ?? 80);
      const finalShippingFee = combinedSubtotal >= freeThreshold ? 0 : baseShip;

      const groupCampaignNames = Array.from(
        new Set(
          list
            .map((x) => (x.campaign_id ? campaignNameMap.get(x.campaign_id) : null))
            .filter((n): n is string => Boolean(n))
        )
      );

      result.push({
        phone,
        name: latestOrder.customer_name,
        lineName: list.find((x) => x.customer_line_name)?.customer_line_name ?? "",
        orders: list,
        latestOrder,
        orderNos: list.map((x) => x.order_no),
        campaignNames: groupCampaignNames,
        hasPendingConfirm: list.some((x) => x.status === "pending_confirm"),
        allShippedOrDone: list.every((x) => x.status === "shipped" || x.status === "completed"),
        mergedItems: Array.from(itemMap.values()),
        totalQty,
        combinedSubtotal,
        finalShippingFee,
        finalTotal: combinedSubtotal + finalShippingFee,
      });
    }

    return result.sort((a, b) => b.orders.length - a.orders.length || b.finalTotal - a.finalTotal);
  }, [orders, settings, campaignNameMap]);

  async function handleCreateCampaign(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;

    setBusyKey("create");
    try {
      const { data, error } = await supabase
        .from("campaigns")
        .insert({
          name,
          status: "open",
          notice: newNotice.trim(),
          cutoff_note: newCutoff.trim(),
          ship_note: newShip.trim(),
        })
        .select("id")
        .single();

      if (error) {
        showToast(`建立檔期失敗：${error.message}`);
        return;
      }

      setNewName("");
      setNewCutoff("");
      setNewShip("");
      setCreateOpen(false);
      await onCampaignsChanged();
      if (data?.id) setSelectedCampaignId(data.id);
      showToast(`已建立檔期「${name}」！上架商品時即可選擇加入此檔期`);
    } finally {
      setBusyKey(null);
    }
  }

  function openEditCampaign() {
    if (!activeCampaign) return;
    setEditName(activeCampaign.name);
    setEditCutoff(activeCampaign.cutoff_note ?? "");
    setEditShip(activeCampaign.ship_note ?? "");
    setEditNotice(activeCampaign.notice ?? "");
    setCreateOpen(false);
    setEditOpen((prev) => !prev);
  }

  async function handleUpdateCampaignInfo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!activeCampaign) return;
    const name = editName.trim();
    if (!name) {
      showToast("請輸入檔期名稱");
      return;
    }

    setBusyKey("edit");
    try {
      const { error } = await supabase
        .from("campaigns")
        .update({
          name,
          cutoff_note: editCutoff.trim(),
          ship_note: editShip.trim(),
          notice: editNotice.trim(),
        })
        .eq("id", activeCampaign.id);

      if (error) {
        showToast(`更新檔期文字失敗：${error.message}`);
        return;
      }

      setEditOpen(false);
      await onCampaignsChanged();
      showToast(`已更新檔期「${name}」文字與公告`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCampaignStatusChange(nextStatus: CampaignStatus) {
    if (!activeCampaign) return;
    if (
      nextStatus !== "open" &&
      !window.confirm(
        `確定將「${activeCampaign.name}」切換為「${CAMPAIGN_STATUS_LABELS[nextStatus]}」嗎？非開放狀態時前台該檔期商品將停止加單。`
      )
    ) {
      return;
    }

    setBusyKey("status");
    try {
      const { error } = await supabase
        .from("campaigns")
        .update({ status: nextStatus })
        .eq("id", activeCampaign.id);

      if (error) {
        showToast(`切換檔期狀態失敗：${error.message}`);
        return;
      }
      await onCampaignsChanged();
      showToast(`檔期狀態已切換為「${CAMPAIGN_STATUS_LABELS[nextStatus]}」`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePublishCampaignDrafts(targetStatus: "preorder" | "in_stock") {
    if (!activeCampaign) return;
    const label = targetStatus === "preorder" ? "預購中" : "現貨";
    if (
      !window.confirm(
        `確定要將「${activeCampaign.name}」內所有「草稿」商品，一鍵公開上架為「${label}」嗎？\n按確定後所有前台客人將立刻看到並可下單！`
      )
    ) {
      return;
    }

    setBusyKey(`publish-${targetStatus}`);
    try {
      const { data, error } = await supabase.rpc("publish_campaign_drafts", {
        p_campaign_id: activeCampaign.id,
        p_target_status: targetStatus,
      });
      if (error) {
        showToast(`一鍵公開上架失敗（請確認已執行最新 SQL）：${error.message}`);
        return;
      }
      const count = typeof data === "number" ? data : 0;
      await onCampaignsChanged();
      showToast(
        count > 0
          ? `開賣成功！已將「${activeCampaign.name}」共 ${count} 款草稿商品正式公開為「${label}」`
          : `「${activeCampaign.name}」目前沒有待公開的草稿商品`
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleArchiveCampaign() {
    if (!activeCampaign) return;
    if (
      !window.confirm(
        `確定要將「${activeCampaign.name}」的所有商品一鍵轉入「過往作品集（/archive）」並將此檔期結案嗎？`
      )
    ) {
      return;
    }

    setBusyKey("archive");
    try {
      const { data, error } = await supabase.rpc("archive_campaign_products", {
        p_campaign_id: activeCampaign.id,
      });
      if (error) {
        showToast(`一鍵轉作品集失敗：${error.message}`);
        return;
      }
      await onCampaignsChanged();
      showToast(`已完成！共 ${typeof data === "number" ? data : 0} 件商品移入作品集並結案`);
    } finally {
      setBusyKey(null);
    }
  }

  async function copySettlementMessage(group: SettledBuyerGroup) {
    if (!activeCampaign) return;
    const itemLines = group.mergedItems
      .map(
        (i) =>
          `・${i.title} × ${i.quantity}（NT$${(i.unitPrice * i.quantity).toLocaleString("zh-TW")}）${
            i.customNote ? `［備註：${i.customNote}］` : ""
          }`
      )
      .join("\n");

    const latest = group.latestOrder;
    const payGuide =
      latest.shipping_method === "711_myship"
        ? `請點此 7-11 賣貨便賣場下單結帳：${BRAND.myShipUrl}`
        : latest.shipping_method === "fami_good"
          ? `稍後傳送全家好賣+專屬連結給您下單取貨喔！`
          : `您選擇郵寄包裹（${PAYMENT_METHOD_LABELS[latest.payment_method]}），請確認明細無誤後依下方帳號／連結完成付款並告知後五碼或截圖！`;

    const campaignTitleForBuyer =
      group.campaignNames.length > 0
        ? group.campaignNames.join(" ＋ ")
        : activeCampaign.name;

    const text = [
      `哈囉 ${group.name} 您好，這裡是兜笑了 All Smiling！`,
      `【${campaignTitleForBuyer}】商品已全部印製到貨，幫您自動合併共 ${group.orders.length} 筆加單（共 ${group.mergedItems.length} 款、總計 ${group.totalQty} 件｜單號：${group.orderNos.join("、")}）：`,
      itemLines,
      `商品小計：NT$ ${group.combinedSubtotal.toLocaleString("zh-TW")}`,
      `運費（${SHIPPING_METHOD_LABELS[latest.shipping_method]}）：${
        group.finalShippingFee === 0 ? "已達免運 NT$ 0" : `NT$ ${group.finalShippingFee}`
      }`,
      `結單總金額：NT$ ${group.finalTotal.toLocaleString("zh-TW")}`,
      payGuide,
      `感謝您這陣子的耐心等待，確認後會盡快為您包裝寄出！`,
    ].join("\n");

    const ok = await copyTextWithFallback(text);
    showToast(
      ok
        ? `已複製 ${group.name} 的「到貨結單 LINE 通知」，直接貼給客人即可`
        : "目前瀏覽器限制自動複製，請改用 Safari／Chrome 開啟後台"
    );
  }

  async function markBuyerBatchShipped(group: SettledBuyerGroup) {
    const tracking = (trackingByPhone[group.phone] ?? "").trim();
    setBusyKey(group.phone);
    try {
      const orderIds = group.orders.map((o) => o.id);
      const { error } = await supabase
        .from("orders")
        .update({
          status: "shipped",
          tracking_number: tracking,
        })
        .in("id", orderIds);

      if (error) {
        showToast(`批次標記出貨失敗：${error.message}`);
        return;
      }
      showToast(`已將 ${group.name} 本檔期共 ${orderIds.length} 筆加單一次標記為「已出貨」！`);
      await loadCampaignOrders();
    } finally {
      setBusyKey(null);
    }
  }

  function exportPrintTotalsCsv() {
    if (!activeCampaign || printTotals.length === 0) {
      showToast("目前沒有可匯出的送印品項");
      return;
    }

    const escapeCsv = (val: string | number) => {
      let s = String(val ?? "");
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };

    const totalAllQty = printTotals.reduce((s, x) => s + x.qty, 0);
    const rows: string[] = [
      [`【${activeCampaign.name}・送印總數表】`, `總件數 ${totalAllQty} 件`, onlyConfirmedForPrint ? "僅含已確認單" : "含全部有效單"]
        .map(escapeCsv)
        .join(","),
      ["商品名稱", "總印量／備貨件數", "購買人數"].map(escapeCsv).join(","),
      ...printTotals.map((p) => [p.title, p.qty, p.buyerPhones.size].map(escapeCsv).join(",")),
    ];

    const csvContent = "\uFEFF" + rows.join("\r\n");
    const filename = `${activeCampaign.name}-送印總表.csv`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });

    if (typeof File !== "undefined" && typeof navigator !== "undefined" && navigator.canShare) {
      const file = new File([blob], filename, { type: "text/csv;charset=utf-8;" });
      if (navigator.canShare({ files: [file] })) {
        void navigator.share({ files: [file], title: filename }).catch(() => {});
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
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast(`已匯出「${activeCampaign.name}」送印總表 CSV`);
  }

  function toggleBuyerPhone(phone: string) {
    setSelectedBuyerPhones((prev) =>
      prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone]
    );
  }

  function toggleAllBuyers() {
    if (selectedBuyerPhones.length === buyerGroups.length) {
      setSelectedBuyerPhones([]);
    } else {
      setSelectedBuyerPhones(buyerGroups.map((g) => g.phone));
    }
  }

  return (
    <div className="space-y-5">
      {/* 1. 檔期選擇與新增控制卡 */}
      <section className="no-print border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-editorial text-base text-[var(--ink-main)]">
            檔期累單與統一結單
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {activeCampaign && (
              <button
                type="button"
                onClick={openEditCampaign}
                className="min-h-[38px] rounded-full border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-4 py-1 text-xs text-[var(--ink-main)] hover:bg-[var(--accent-butter)] cursor-pointer"
              >
                {editOpen ? "收起編輯" : "編輯檔期文字"}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditOpen(false);
                setCreateOpen((prev) => !prev);
              }}
              className="min-h-[38px] rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] px-4 py-1 text-xs text-[var(--bg-canvas)] cursor-pointer"
            >
              {createOpen ? "收起新增" : "＋ 建立新檔期"}
            </button>
          </div>
        </div>

        {editOpen && activeCampaign && (
          <form
            onSubmit={(e) => void handleUpdateCampaignInfo(e)}
            className="space-y-3 border border-[var(--accent-camel)] bg-[var(--bg-canvas)] p-4 text-xs"
          >
            <div className="font-bold text-[var(--ink-main)]">
              編輯目前檔期文字（即時同步前台公告橫幅）
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-[var(--ink-main)]">檔期名稱 *</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--ink-main)]">預計結單說明</label>
                <input
                  type="text"
                  value={editCutoff}
                  onChange={(e) => setEditCutoff(e.target.value)}
                  placeholder="例：預計 1/15 結單送印"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--ink-main)]">預計到貨出貨說明</label>
                <input
                  type="text"
                  value={editShip}
                  onChange={(e) => setEditShip(e.target.value)}
                  placeholder="例：預計 1 月底到貨通知結單"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-[var(--ink-main)]">前台橫幅說明文字</label>
                <input
                  type="text"
                  value={editNotice}
                  onChange={(e) => setEditNotice(e.target.value)}
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="min-h-[38px] border border-[var(--line-soft)] px-4 py-1.5 text-xs text-[var(--ink-muted)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busyKey === "edit"}
                className="min-h-[38px] rounded-full bg-[var(--ink-main)] px-5 py-1.5 text-xs text-[var(--bg-canvas)] cursor-pointer"
              >
                {busyKey === "edit" ? "儲存中..." : "儲存檔期文字"}
              </button>
            </div>
          </form>
        )}

        {createOpen && (
          <form
            onSubmit={(e) => void handleCreateCampaign(e)}
            className="space-y-3 border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-4 text-xs"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-[var(--ink-main)]">檔期名稱 *</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="例：2027 春節春聯檔期"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--ink-main)]">預計結單說明</label>
                <input
                  type="text"
                  value={newCutoff}
                  onChange={(e) => setNewCutoff(e.target.value)}
                  placeholder="例：預計 1/15 結單送印"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[var(--ink-main)]">預計到貨出貨說明</label>
                <input
                  type="text"
                  value={newShip}
                  onChange={(e) => setNewShip(e.target.value)}
                  placeholder="例：預計 1 月底到貨通知結單"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-[var(--ink-main)]">前台橫幅說明文字</label>
                <input
                  type="text"
                  value={newNotice}
                  onChange={(e) => setNewNotice(e.target.value)}
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busyKey === "create"}
                className="min-h-[40px] rounded-full bg-[var(--ink-main)] px-5 py-1.5 text-xs text-[var(--bg-canvas)] cursor-pointer"
              >
                {busyKey === "create" ? "建立中..." : "確認建立檔期"}
              </button>
            </div>
          </form>
        )}

        {campaigns.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">
            尚未建立任何檔期。點右上角「＋ 建立新檔期」（例如「2027 春節春聯檔期」），即可讓商品加入持續加單模式！
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                value={selectedCampaignId}
                onChange={(e) => {
                  setSelectedCampaignId(e.target.value);
                  setSelectedBuyerPhones([]);
                  setEditOpen(false);
                }}
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
              >
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{CAMPAIGN_STATUS_LABELS[c.status]}）
                  </option>
                ))}
              </select>

              {activeCampaign && (
                <select
                  aria-label="切換檔期階段"
                  disabled={busyKey === "status"}
                  value={activeCampaign.status}
                  onChange={(e) => void handleCampaignStatusChange(e.target.value as CampaignStatus)}
                  className="w-full border border-[var(--ink-main)] bg-[var(--accent-butter)]/50 px-3 py-2 text-xs"
                >
                  {(Object.keys(CAMPAIGN_STATUS_LABELS) as CampaignStatus[]).map((st) => (
                    <option key={st} value={st}>
                      階段：{CAMPAIGN_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {activeCampaign && (
              <div className="space-y-2.5 pt-1 text-xs">
                {campaigns.length >= 2 && (
                  <div className="border border-[var(--accent-camel)]/70 bg-[var(--bg-canvas)] p-3 space-y-2">
                    <div className="font-bold text-[var(--ink-main)]">
                      跨檔期大合併（勾選要一起合併結單的檔期，同手機自動合成 1 包・免手動併單）：
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {campaigns.map((c) => {
                        const isPrimary = c.id === selectedCampaignId;
                        const isChecked = effectiveCampaignIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`inline-flex min-h-[34px] items-center gap-1.5 border px-2.5 py-1 transition ${
                              isChecked
                                ? "border-[var(--ink-main)] bg-[var(--accent-butter)]/65 font-bold text-[var(--ink-main)]"
                                : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-muted)]"
                            } ${isPrimary ? "cursor-default" : "cursor-pointer"}`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={isPrimary}
                              onChange={() => toggleExtraCampaign(c.id)}
                            />
                            <span>
                              {c.name}
                              {isPrimary ? "（主檔期）" : ""}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--ink-muted)]">
                    {effectiveCampaignIds.length > 1
                      ? `跨 ${effectiveCampaignIds.length} 檔期合併（${combinedCampaignLabel}）：`
                      : "本檔期"}
                    共 <strong>{buyerGroups.length}</strong> 位買家、累計{" "}
                    <strong>{orders.length}</strong> 筆加單
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyKey === "publish-preorder"}
                      onClick={() => void handlePublishCampaignDrafts("preorder")}
                      className="min-h-[36px] border border-[var(--ink-main)] bg-[var(--accent-butter)] px-3 py-1 text-xs font-bold text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
                    >
                      一鍵公開本檔期草稿（轉預購）
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === "publish-in_stock"}
                      onClick={() => void handlePublishCampaignDrafts("in_stock")}
                      className="min-h-[36px] border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--ink-main)] hover:bg-[var(--accent-butter)] disabled:opacity-40 cursor-pointer"
                    >
                      草稿轉現貨開賣
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === "archive"}
                      onClick={() => void handleArchiveCampaign()}
                      className="min-h-[36px] border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)] cursor-pointer"
                    >
                      主檔期結束：商品一鍵轉作品集
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {activeCampaign && (
        <>
          {/* 2. 送印總量統計卡 */}
          <section className="no-print border border-[var(--line-soft)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-soft)] pb-2.5">
              <h3 className="text-sm font-bold text-[var(--ink-main)]">
                整批送印總表（{printTotals.reduce((s, p) => s + p.qty, 0)} 件）
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyConfirmedForPrint}
                    onChange={(e) => setOnlyConfirmedForPrint(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>排除未 LINE 確認單</span>
                </label>
                <button
                  type="button"
                  onClick={exportPrintTotalsCsv}
                  className="min-h-[36px] border border-[var(--ink-main)] bg-[var(--accent-butter)] px-3 py-1 text-xs text-[var(--ink-main)] cursor-pointer"
                >
                  匯出送印總表 CSV
                </button>
              </div>
            </div>

            {loadingOrders ? (
              <SmilingLoader label="正在彙整檔期送印總數" compact />
            ) : printTotals.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">本檔期目前尚無有效加單。</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {printTotals.map((p) => (
                  <div
                    key={p.title}
                    className="flex items-center justify-between border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                  >
                    <span className="truncate font-bold text-[var(--ink-main)]">{p.title}</span>
                    <span className="shrink-0 font-bold text-[var(--accent-camel)]">
                      {p.qty} 件（{p.buyerPhones.size} 人）
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3. 本檔期買家自動歸戶結單總表（0 次手動併單） */}
          <section className="no-print space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink-main)]">
                買家自動歸戶結單總表（每人 1 張合併單）
              </h3>
              {buyerGroups.length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  <button
                    type="button"
                    onClick={toggleAllBuyers}
                    className="min-h-[38px] border border-[var(--ink-main)] bg-[var(--bg-surface)] px-3 py-1 cursor-pointer"
                  >
                    {selectedBuyerPhones.length === buyerGroups.length
                      ? `取消全選 (${buyerGroups.length})`
                      : `全選買家 (${buyerGroups.length})`}
                  </button>
                  <button
                    type="button"
                    disabled={selectedBuyerPhones.length === 0}
                    onClick={() =>
                      setPrintGroups(
                        buyerGroups.filter((g) => selectedBuyerPhones.includes(g.phone))
                      )
                    }
                    className="min-h-[38px] border border-[var(--ink-main)] bg-[var(--ink-main)] px-3.5 py-1 text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
                  >
                    批次印合併 A5 貨單（{selectedBuyerPhones.length} 人）
                  </button>
                </div>
              )}
            </div>

            {buyerGroups.length === 0 ? (
              <div className="border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] py-10 text-center text-xs text-[var(--ink-muted)]">
                本檔期目前還沒有買家加單紀錄。
              </div>
            ) : (
              buyerGroups.map((group) => {
                const checked = selectedBuyerPhones.includes(group.phone);
                const latest = group.latestOrder;
                return (
                  <article
                    key={group.phone}
                    className={`border bg-[var(--bg-surface)] p-4 space-y-3 ${
                      checked ? "border-[var(--ink-main)]" : "border-[var(--line-soft)]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-soft)] pb-2.5">
                      <div className="flex items-center gap-1.5">
                        <label className="inline-flex h-10 w-10 -ml-2 items-center justify-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleBuyerPhone(group.phone)}
                            className="h-5 w-5"
                          />
                        </label>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-editorial text-sm text-[var(--ink-main)]">
                              {group.name}
                            </span>
                            <span className="text-xs text-[var(--ink-muted)]">{group.phone}</span>
                            <span className="border border-[var(--ink-main)] bg-[var(--accent-butter)] px-2 py-0.5 text-xs font-bold">
                              累計 {group.orders.length} 筆・共 {group.totalQty} 件
                            </span>
                            {group.campaignNames.length > 1 && (
                              <span className="border border-[var(--accent-camel)] bg-[var(--bg-band)] px-2 py-0.5 text-xs font-bold text-[var(--ink-main)]">
                                跨 {group.campaignNames.length} 檔期自動合併
                              </span>
                            )}
                            {group.hasPendingConfirm && (
                              <span className="border border-[var(--accent-cny)] bg-[#FAF1F0] px-2 py-0.5 text-xs text-[var(--accent-cny)]">
                                含未 LINE 確認單
                              </span>
                            )}
                            {group.allShippedOrDone && (
                              <span className="border border-[var(--line-soft)] bg-[var(--bg-band)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                                已全數出貨
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--ink-muted)]">
                            單號：{group.orderNos.join("、")}
                          </div>
                        </div>
                      </div>

                      <div className="text-right text-xs">
                        <div className="font-editorial text-base text-[var(--ink-main)]">
                          結單總額 NT$ {group.finalTotal.toLocaleString("zh-TW")}
                        </div>
                        <div className="text-[var(--ink-muted)]">
                          小計 {group.combinedSubtotal.toLocaleString("zh-TW")} ＋ 運費{" "}
                          {group.finalShippingFee === 0 ? "免運 0" : group.finalShippingFee}
                        </div>
                      </div>
                    </div>

                    {/* 合併品項清單 */}
                    <div className="space-y-1 text-xs">
                      {group.mergedItems.map((it, idx) => (
                        <div key={idx} className="flex justify-between gap-2">
                          <span>
                            ・{it.title} × {it.quantity}
                            {it.customNote ? `（備註：${it.customNote}）` : ""}
                          </span>
                          <span className="shrink-0 text-[var(--ink-muted)]">
                            NT$ {(it.unitPrice * it.quantity).toLocaleString("zh-TW")}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="text-xs text-[var(--ink-muted)]">
                      最新取貨：{SHIPPING_METHOD_LABELS[latest.shipping_method]}（
                      {PAYMENT_METHOD_LABELS[latest.payment_method]}）｜發票：
                      {latest.invoice_type === "three_part"
                        ? `三聯（統編 ${latest.invoice_tax_id}／${latest.invoice_title}）`
                        : "二聯手寫"}
                    </div>

                    {/* 3 顆實戰結單神鈕 */}
                    <div className="grid grid-cols-1 gap-2 border-t border-[var(--line-soft)] pt-3 sm:grid-cols-12">
                      <input
                        type="text"
                        value={trackingByPhone[group.phone] ?? ""}
                        onChange={(e) =>
                          setTrackingByPhone((prev) => ({
                            ...prev,
                            [group.phone]: e.target.value,
                          }))
                        }
                        placeholder="填入寄件編號（一次同步全部加單）"
                        className="sm:col-span-5 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                      />
                      <div className="sm:col-span-7 flex flex-wrap gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => void copySettlementMessage(group)}
                          className="min-h-[38px] flex-1 border border-[var(--ink-main)] bg-[var(--accent-butter)] px-3 py-1.5 text-[var(--ink-main)] cursor-pointer"
                        >
                          複製到貨結單 LINE
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintGroups([group])}
                          className="min-h-[38px] border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[var(--ink-main)] cursor-pointer"
                        >
                          印合併 A5
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === group.phone}
                          onClick={() => void markBuyerBatchShipped(group)}
                          className="min-h-[38px] border border-[var(--ink-main)] bg-[var(--ink-main)] px-3 py-1.5 text-[var(--bg-canvas)] disabled:opacity-50 cursor-pointer"
                        >
                          全部標記出貨
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </>
      )}

      {/* 合併後 A5 總出貨單列印視窗（一買家一頁，含揀貨格與手寫發票確認框） */}
      {printGroups.length > 0 && activeCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 print:static print:block print:bg-white print:p-0">
          <div className="max-h-[92dvh] w-full max-w-[148mm] overflow-y-auto border border-[var(--line-soft)] bg-white p-6 text-[var(--ink-main)] shadow-xl print:max-h-none print:max-w-none print:overflow-visible print:border-0 print:p-0 print:shadow-none space-y-6">
            <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-[var(--line-soft)] bg-white pb-3">
              <span className="text-xs text-[var(--ink-muted)]">
                檔期合併 A5 總出貨單（共 {printGroups.length} 位買家，一買家一頁）
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="rounded-full bg-[var(--ink-main)] px-4 py-1.5 text-xs text-white cursor-pointer"
                >
                  列印全部（{printGroups.length} 張）
                </button>
                <button
                  type="button"
                  aria-label="關閉預覽"
                  onClick={() => setPrintGroups([])}
                  className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
                >
                  <IconClose className="h-4 w-4" />
                </button>
              </div>
            </div>

            {printGroups.map((group, idx) => {
              const latest = group.latestOrder;
              return (
                <div
                  key={group.phone}
                  className={`space-y-4 text-xs ${
                    idx < printGroups.length - 1
                      ? "border-b-2 border-dashed border-neutral-300 pb-8 print:border-0 print:pb-0 print:[break-after:page]"
                      : ""
                  }`}
                >
                  <div className="flex items-baseline justify-between border-b border-black pb-2.5">
                    <div>
                      <div className="font-editorial text-lg tracking-[0.12em]">
                        {BRAND.nameZh} {BRAND.nameEn}
                      </div>
                      <div className="text-[11px] font-bold">
                        {group.campaignNames.length > 0
                          ? group.campaignNames.join(" ＋ ")
                          : activeCampaign.name}
                        ・合併出貨總單（共 {group.orders.length} 筆累單・總計 {group.totalQty} 件）
                      </div>
                    </div>
                    <div className="text-right text-[10px] text-neutral-600">
                      {group.orderNos.join(" / ")}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 border-b border-neutral-300 pb-3">
                    <div className="space-y-1">
                      <div className="text-[10px] text-neutral-500">收件人資訊</div>
                      <div className="font-bold">{group.name}</div>
                      <div>{group.phone}</div>
                      {group.lineName && <div>LINE：{group.lineName}</div>}
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] text-neutral-500">配送方式</div>
                      <div>
                        {SHIPPING_METHOD_LABELS[latest.shipping_method]}（
                        {PAYMENT_METHOD_LABELS[latest.payment_method]}）
                      </div>
                      {latest.shipping_method === "post" && latest.shipping_address && (
                        <div>
                          {latest.shipping_postal_code} {latest.shipping_city}
                          {latest.shipping_district}
                          {latest.shipping_address}
                        </div>
                      )}
                    </div>
                  </div>

                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-black text-left text-[11px]">
                        <th className="py-1.5 w-7 text-center">揀</th>
                        <th className="py-1.5">合併品項與客製備註</th>
                        <th className="py-1.5 text-center w-12">數量</th>
                        <th className="py-1.5 text-right w-20">小計</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200">
                      {group.mergedItems.map((item, i) => (
                        <tr key={i}>
                          <td className="py-2 text-center align-top">
                            <span className="inline-block h-3.5 w-3.5 border border-black" />
                          </td>
                          <td className="py-2 pr-2">
                            <div>{item.title}</div>
                            {item.customNote && (
                              <div className="text-[10px] text-neutral-700">
                                客製備註：{item.customNote}
                              </div>
                            )}
                          </td>
                          <td className="py-2 text-center font-bold">{item.quantity}</td>
                          <td className="py-2 text-right">
                            NT$ {(item.unitPrice * item.quantity).toLocaleString("zh-TW")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="flex items-end justify-between border-t border-black pt-2.5">
                    <div className="text-xs font-bold">總件數：共 {group.totalQty} 件</div>
                    <div className="w-44 space-y-1 text-right">
                      <div className="flex justify-between text-[11px] text-neutral-600">
                        <span>商品小計</span>
                        <span>NT$ {group.combinedSubtotal.toLocaleString("zh-TW")}</span>
                      </div>
                      <div className="flex justify-between text-[11px] text-neutral-600">
                        <span>運費</span>
                        <span>
                          {group.finalShippingFee === 0 ? "免運 0" : `NT$ ${group.finalShippingFee}`}
                        </span>
                      </div>
                      <div className="flex justify-between font-editorial text-sm font-bold pt-1 border-t border-neutral-300">
                        <span>結單總額</span>
                        <span>NT$ {group.finalTotal.toLocaleString("zh-TW")}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 border border-black p-2.5 text-[11px]">
                    <span className="mt-0.5 inline-block h-3.5 w-3.5 shrink-0 border border-black" />
                    <div>
                      <span className="font-bold">已開立並隨貨附手寫發票：</span>
                      {latest.invoice_type === "three_part"
                        ? `三聯式（統編 ${latest.invoice_tax_id}／抬頭 ${latest.invoice_title}）`
                        : "二聯式手寫發票"}
                    </div>
                  </div>

                  <div className="pt-3 text-center text-[11px] text-neutral-600 border-t border-dashed border-neutral-300">
                    謝謝您支持兜笑了 All Smiling，願您天天開心，天天兜笑著！｜官方 LINE@：{BRAND.lineAtId}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
