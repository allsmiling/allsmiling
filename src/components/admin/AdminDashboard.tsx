"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CAMPAIGN_STATUS_LABELS,
  DEFAULT_CATEGORIES,
  getCategoryLabel,
  SHIPPING_METHOD_LABELS,
  STATUS_LABELS,
  type CampaignRow,
  type ProductCategory,
  type ProductRow,
  type ProductStatus,
  type ShippingMethod,
  type StoreSettingsRow,
} from "@/types/shop";
import { rotateExistingImageToDiamond, uploadProductImage } from "@/lib/imageUpload";
import { IconClose } from "@/components/Icons";
import { OrdersManager } from "@/components/admin/OrdersManager";
import { CampaignManager } from "@/components/admin/CampaignManager";
import { PrepSummaryManager } from "@/components/admin/PrepSummaryManager";
import { BulkUploadProductsModal } from "@/components/admin/BulkUploadProductsModal";
import { SmilingLoader } from "@/components/SmilingLoader";

interface AdminDashboardProps {
  supabase: SupabaseClient;
  adminEmail: string;
  onSignOut: () => Promise<void>;
}

interface ProductFormState {
  id: string | null;
  title: string;
  subtitle: string;
  slug: string;
  category: ProductCategory;
  tagsText: string;
  campaign_id: string;
  status: ProductStatus;
  price: string;
  original_price: string;
  max_qty_per_order: string;
  stock: string;
  is_featured: boolean;
  allow_custom_note: boolean;
  custom_note_label: string;
  custom_note_placeholder: string;
  custom_note_required: boolean;
  custom_note_per_item: boolean;
  estimated_ship_window: string;
  care_note: string;
  description: string;
  season_tag: string;
  images: string[];
}

const EMPTY_FORM: ProductFormState = {
  id: null,
  title: "",
  subtitle: "",
  slug: "",
  category: DEFAULT_CATEGORIES[0],
  tagsText: "",
  campaign_id: "",
  status: "draft",
  price: "100",
  original_price: "",
  max_qty_per_order: "",
  stock: "10",
  is_featured: false,
  allow_custom_note: false,
  custom_note_label: "",
  custom_note_placeholder: "",
  custom_note_required: false,
  custom_note_per_item: false,
  estimated_ship_window: "",
  care_note: "",
  description: "",
  season_tag: "2027-cny",
  images: [],
};

function generateSlug(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const suffix = Math.random().toString(36).slice(2, 6);
  return ascii ? `${ascii}-${suffix}` : `item-${Date.now().toString(36)}-${suffix}`;
}

export function AdminDashboard({ supabase, adminEmail, onSignOut }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<"orders" | "campaigns" | "prep" | "products">("orders");
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [settings, setSettings] = useState<StoreSettingsRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"all" | ProductStatus>("all");

  const [editorOpen, setEditorOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [pauseMessageDraft, setPauseMessageDraft] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");

  // 商店設定區預設收合，讓阿棠手機打開後台首屏直接看到最新訂單
  const [storePanelOpen, setStorePanelOpen] = useState(false);
  const [shippingEditorOpen, setShippingEditorOpen] = useState(false);
  const [freeThresholdDraft, setFreeThresholdDraft] = useState("1500");
  const [fee711Draft, setFee711Draft] = useState("38");
  const [feeFamiDraft, setFeeFamiDraft] = useState("39");
  const [feePostDraft, setFeePostDraft] = useState("80");
  const [maxQtyPerItemDraft, setMaxQtyPerItemDraft] = useState("50");
  const [maxTotalQtyDraft, setMaxTotalQtyDraft] = useState("100");
  const [enabledShippingDraft, setEnabledShippingDraft] = useState<ShippingMethod[]>([
    "711_myship",
    "fami_good",
    "post",
  ]);

  const [pwOpen, setPwOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);

  // 商品庫存多選批次修改（售價、原價、庫存、狀態、檔期、商品說明、預計出貨、保養、封面轉 45° 菱形）
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [batchPriceDraft, setBatchPriceDraft] = useState("");
  const [batchOrigPriceDraft, setBatchOrigPriceDraft] = useState("");
  const [batchStockDraft, setBatchStockDraft] = useState("");
  const [batchStatusDraft, setBatchStatusDraft] = useState<"" | ProductStatus>("");
  const [batchCampaignDraft, setBatchCampaignDraft] = useState<string>("__keep__");
  const [batchDescDraft, setBatchDescDraft] = useState("");
  const [batchShipWindowDraft, setBatchShipWindowDraft] = useState("");
  const [batchCareNoteDraft, setBatchCareNoteDraft] = useState("");
  const [batchBusyText, setBatchBusyText] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [productsRes, settingsRes, campaignsRes] = await Promise.all([
      supabase
        .from("products")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false }),
      supabase.from("store_settings").select("*").eq("id", 1).maybeSingle(),
      supabase.from("campaigns").select("*").order("created_at", { ascending: false }),
    ]);

    if (productsRes.error) {
      showToast(`讀取商品失敗：${productsRes.error.message}`);
    } else {
      setProducts((productsRes.data ?? []) as ProductRow[]);
    }

    if (campaignsRes.data) {
      setCampaigns(campaignsRes.data as CampaignRow[]);
    }

    if (settingsRes.data) {
      const s = settingsRes.data as StoreSettingsRow;
      setSettings(s);
      setPauseMessageDraft(s.pause_message);
      setFreeThresholdDraft(String(s.free_shipping_threshold ?? 1500));
      setFee711Draft(String(s.shipping_fee_711 ?? 38));
      setFeeFamiDraft(String(s.shipping_fee_fami ?? 39));
      setFeePostDraft(String(s.shipping_fee_post ?? 80));
      setMaxQtyPerItemDraft(String(s.max_qty_per_item ?? 50));
      setMaxTotalQtyDraft(String(s.max_total_qty_per_order ?? 100));
      setEnabledShippingDraft(
        Array.isArray(s.enabled_shipping_methods) && s.enabled_shipping_methods.length > 0
          ? s.enabled_shipping_methods
          : ["711_myship", "fami_good", "post"]
      );
    }
    setLoading(false);
  }, [supabase, showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  async function toggleStorePause() {
    if (!settings) return;
    const nextPaused = !settings.is_paused;
    const confirmMsg = nextPaused
      ? "確定要開啟「暫停接單」嗎？開啟後全站買家將暫時無法加入提籃與下單。"
      : "確定要「恢復正常接單」嗎？";
    if (!window.confirm(confirmMsg)) {
      return;
    }

    const { error } = await supabase
      .from("store_settings")
      .update({
        is_paused: nextPaused,
        pause_message: pauseMessageDraft.trim() || settings.pause_message,
      })
      .eq("id", 1);

    if (error) {
      showToast(`更新失敗：${error.message}`);
      return;
    }

    setSettings({ ...settings, is_paused: nextPaused, pause_message: pauseMessageDraft.trim() || settings.pause_message });
    showToast(nextPaused ? "已開啟「暫停接單」模式" : "已恢復正常接單");
  }

  async function savePauseMessage() {
    if (!settings) return;
    const { error } = await supabase
      .from("store_settings")
      .update({ pause_message: pauseMessageDraft.trim() })
      .eq("id", 1);
    if (error) {
      showToast(`儲存失敗：${error.message}`);
      return;
    }
    setSettings({ ...settings, pause_message: pauseMessageDraft.trim() });
    showToast("已更新暫停接單公告文字");
  }

  function toggleShippingMethodDraft(method: ShippingMethod) {
    setEnabledShippingDraft((prev) => {
      if (prev.includes(method)) {
        if (prev.length <= 1) {
          showToast("至少必須保留一種取貨方式");
          return prev;
        }
        return prev.filter((m) => m !== method);
      }
      const order: ShippingMethod[] = ["711_myship", "fami_good", "post"];
      return order.filter((m) => prev.includes(m) || m === method);
    });
  }

  async function saveShippingSettings() {
    if (!settings) return;
    if (enabledShippingDraft.length === 0) {
      showToast("請至少勾選一種取貨方式");
      return;
    }
    const freeThreshold = Math.max(0, Number.parseInt(freeThresholdDraft, 10) || 0);
    const fee711 = Math.max(0, Number.parseInt(fee711Draft, 10) || 0);
    const feeFami = Math.max(0, Number.parseInt(feeFamiDraft, 10) || 0);
    const feePost = Math.max(0, Number.parseInt(feePostDraft, 10) || 0);
    const maxQtyPerItem = Math.max(1, Number.parseInt(maxQtyPerItemDraft, 10) || 20);
    const maxTotalQty = Math.max(
      maxQtyPerItem,
      Number.parseInt(maxTotalQtyDraft, 10) || maxQtyPerItem
    );

    const { error } = await supabase
      .from("store_settings")
      .update({
        free_shipping_threshold: freeThreshold,
        shipping_fee_711: fee711,
        shipping_fee_fami: feeFami,
        shipping_fee_post: feePost,
        max_qty_per_item: maxQtyPerItem,
        max_total_qty_per_order: maxTotalQty,
        enabled_shipping_methods: enabledShippingDraft,
      })
      .eq("id", 1);

    if (error) {
      showToast(`更新設定失敗：${error.message}`);
      return;
    }

    setMaxQtyPerItemDraft(String(maxQtyPerItem));
    setMaxTotalQtyDraft(String(maxTotalQty));
    setSettings({
      ...settings,
      free_shipping_threshold: freeThreshold,
      shipping_fee_711: fee711,
      shipping_fee_fami: feeFami,
      shipping_fee_post: feePost,
      max_qty_per_item: maxQtyPerItem,
      max_total_qty_per_order: maxTotalQty,
      enabled_shipping_methods: enabledShippingDraft,
    });
    setShippingEditorOpen(false);
    showToast(
      `已更新商店設定（單品上限 ${maxQtyPerItem} 件／整單上限 ${maxTotalQty} 件）`
    );
  }

  const availableCategories =
    settings?.custom_categories && settings.custom_categories.length > 0
      ? settings.custom_categories
      : DEFAULT_CATEGORIES;

  async function handleAddCustomCategory() {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (availableCategories.includes(trimmed)) {
      setForm((prev) => ({ ...prev, category: trimmed }));
      setNewCategoryName("");
      return;
    }

    const nextList = [...availableCategories, trimmed];
    const { error } = await supabase
      .from("store_settings")
      .update({ custom_categories: nextList })
      .eq("id", 1);

    if (error) {
      showToast(`新增分類失敗（請確認已執行最新 SQL）：${error.message}`);
      return;
    }

    if (settings) {
      setSettings({ ...settings, custom_categories: nextList });
    }
    setForm((prev) => ({ ...prev, category: trimmed }));
    setNewCategoryName("");
    showToast(`已新增並套用分類「${trimmed}」`);
  }

  function openNewProduct() {
    setForm({
      ...EMPTY_FORM,
      category: availableCategories[0] ?? DEFAULT_CATEGORIES[0],
    });
    setFormError(null);
    setEditorOpen(true);
  }

  function openEditProduct(p: ProductRow) {
    setFormError(null);
    setForm({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle,
      slug: p.slug,
      category: getCategoryLabel(p.category),
      tagsText: (p.tags ?? []).join(", "),
      campaign_id: p.campaign_id ?? "",
      status: p.status,
      price: String(p.price),
      original_price:
        typeof p.original_price === "number" && p.original_price > 0
          ? String(p.original_price)
          : "",
      max_qty_per_order:
        typeof p.max_qty_per_order === "number" && p.max_qty_per_order > 0
          ? String(p.max_qty_per_order)
          : "",
      stock: String(p.stock),
      is_featured: p.is_featured,
      allow_custom_note: p.allow_custom_note,
      custom_note_label: p.custom_note_label ?? "",
      custom_note_placeholder: p.custom_note_placeholder ?? "",
      custom_note_required: Boolean(p.custom_note_required),
      custom_note_per_item: Boolean(p.custom_note_per_item),
      estimated_ship_window: p.estimated_ship_window,
      care_note: p.care_note,
      description: p.description,
      season_tag: p.season_tag,
      images: p.images ?? [],
    });
    setEditorOpen(true);
  }

  async function handleImageFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of Array.from(files)) {
        const url = await uploadProductImage(supabase, file);
        uploadedUrls.push(url);
      }
      setForm((prev) => ({ ...prev, images: [...prev.images, ...uploadedUrls] }));
      showToast(`已完成壓縮並去除 GPS 定位，上傳 ${uploadedUrls.length} 張圖片`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "圖片上傳發生錯誤");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  function removeImageAt(index: number) {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  }

  function makeCoverImage(index: number) {
    if (index <= 0) return;
    setForm((prev) => {
      const next = [...prev.images];
      const [picked] = next.splice(index, 1);
      if (!picked) return prev;
      return { ...prev, images: [picked, ...next] };
    });
    showToast("已將此張圖片設為第 1 張封面（記得按下方「儲存商品」）");
  }

  async function handleRotateImageDiamond(index: number, angle: -45 | 45) {
    const targetUrl = form.images[index];
    if (!targetUrl) return;
    setUploading(true);
    try {
      const newUrl = await rotateExistingImageToDiamond(supabase, targetUrl, angle);
      setForm((prev) => ({
        ...prev,
        images: prev.images.map((u, i) => (i === index ? newUrl : u)),
      }));
      showToast(
        `已將第 ${index + 1} 張轉為白底${angle < 0 ? "左轉" : "右轉"} 45° 正菱形（請按「儲存商品」生效）`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "旋轉菱形失敗，請再試一次");
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveProduct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const title = form.title.trim();
    if (!title) {
      setFormError("請輸入商品名稱");
      return;
    }

    const priceNum = Math.max(0, Number.parseInt(form.price, 10) || 0);
    const originalPriceParsed = form.original_price.trim()
      ? Number.parseInt(form.original_price.trim(), 10)
      : null;
    const originalPriceNum =
      originalPriceParsed !== null && Number.isFinite(originalPriceParsed) && originalPriceParsed > 0
        ? originalPriceParsed
        : null;
    const maxQtyParsed = form.max_qty_per_order.trim()
      ? Number.parseInt(form.max_qty_per_order.trim(), 10)
      : null;
    const maxQtyNum =
      maxQtyParsed !== null && Number.isFinite(maxQtyParsed) && maxQtyParsed >= 1
        ? maxQtyParsed
        : null;
    const stockNum = Math.max(0, Number.parseInt(form.stock, 10) || 0);
    const slug = form.slug.trim() || generateSlug(title);

    const parsedTags = form.tagsText
      .split(/[,，、\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      title,
      subtitle: form.subtitle.trim(),
      slug,
      category: form.category,
      tags: parsedTags,
      campaign_id: form.campaign_id || null,
      status: form.status,
      price: priceNum,
      original_price: originalPriceNum,
      max_qty_per_order: maxQtyNum,
      stock: stockNum,
      is_featured: form.is_featured,
      allow_custom_note: form.allow_custom_note,
      custom_note_label: form.allow_custom_note ? form.custom_note_label.trim() : "",
      custom_note_placeholder: form.allow_custom_note ? form.custom_note_placeholder.trim() : "",
      custom_note_required: form.allow_custom_note ? form.custom_note_required : false,
      custom_note_per_item: form.allow_custom_note ? form.custom_note_per_item : false,
      estimated_ship_window: form.estimated_ship_window.trim(),
      care_note: form.care_note.trim(),
      description: form.description.trim(),
      season_tag: form.season_tag.trim(),
      images: form.images,
    };

    setSaving(true);
    try {
      const res = form.id
        ? await supabase.from("products").update(payload).eq("id", form.id)
        : await supabase.from("products").insert(payload);

      if (res.error) {
        setFormError(`儲存失敗：${res.error.message}`);
        showToast(`儲存失敗：${res.error.message}`);
        return;
      }

      setEditorOpen(false);
      showToast(form.id ? "商品已更新" : "新商品已建立");
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "儲存商品時發生未知錯誤";
      setFormError(`儲存失敗：${msg}`);
      showToast(`儲存失敗：${msg}`);
    } finally {
      setSaving(false);
    }
  }

  async function adjustStock(p: ProductRow, delta: number) {
    const nextStock = Math.max(0, p.stock + delta);
    const { error } = await supabase
      .from("products")
      .update({ stock: nextStock })
      .eq("id", p.id);

    if (error) {
      showToast(`調整庫存失敗：${error.message}`);
      return;
    }

    setProducts((prev) =>
      prev.map((item) => (item.id === p.id ? { ...item, stock: nextStock } : item))
    );
  }

  async function quickStatusChange(p: ProductRow, nextStatus: ProductStatus) {
    const { error } = await supabase
      .from("products")
      .update({ status: nextStatus })
      .eq("id", p.id);

    if (error) {
      showToast(`切換狀態失敗：${error.message}`);
      return;
    }

    setProducts((prev) =>
      prev.map((item) => (item.id === p.id ? { ...item, status: nextStatus } : item))
    );
    showToast(`「${p.title}」已切換為「${STATUS_LABELS[nextStatus]}」`);
  }

  async function duplicateProduct(p: ProductRow) {
    const { error } = await supabase.from("products").insert({
      title: `${p.title}（複製）`,
      subtitle: p.subtitle,
      slug: generateSlug(p.slug),
      category: p.category,
      tags: p.tags ?? [],
      campaign_id: p.campaign_id ?? null,
      status: "draft",
      price: p.price,
      original_price: p.original_price ?? null,
      max_qty_per_order: p.max_qty_per_order ?? null,
      stock: p.stock,
      is_featured: false,
      allow_custom_note: p.allow_custom_note,
      custom_note_label: p.custom_note_label ?? "",
      custom_note_placeholder: p.custom_note_placeholder ?? "",
      custom_note_required: Boolean(p.custom_note_required),
      custom_note_per_item: Boolean(p.custom_note_per_item),
      estimated_ship_window: p.estimated_ship_window,
      care_note: p.care_note,
      description: p.description,
      season_tag: p.season_tag,
      images: p.images,
    });

    if (error) {
      showToast(`複製失敗：${error.message}`);
      return;
    }

    showToast("已複製為草稿商品");
    await loadData();
  }

  async function deleteProduct(p: ProductRow) {
    if (!window.confirm(`確定要刪除「${p.title}」嗎？若只是停售建議改為「作品集」或「已下架」。`)) {
      return;
    }
    const { error } = await supabase.from("products").delete().eq("id", p.id);
    if (error) {
      showToast(`刪除失敗：${error.message}`);
      return;
    }
    showToast("已刪除商品");
    setProducts((prev) => prev.filter((item) => item.id !== p.id));
  }

  async function copyProductUrl(slug: string) {
    try {
      const url = `${window.location.origin}/product/${slug}`;
      await navigator.clipboard.writeText(url);
      showToast("已複製商品分享連結，可直接貼到 IG / LINE");
    } catch {
      showToast("複製失敗，請手動複製網址");
    }
  }

  async function handleChangePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast("新密碼至少需要 6 碼");
      return;
    }
    setPwSaving(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setPwSaving(false);
    if (error) {
      showToast(`修改密碼失敗：${error.message}`);
      return;
    }
    setNewPassword("");
    setPwOpen(false);
    showToast("密碼已更新，下次登入請使用新密碼");
  }

  async function handleEnterPreviewMode() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      showToast("登入逾時，請重新整理後再試");
      return;
    }

    const res = await fetch("/api/preview", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      showToast(data.error ?? "無法開啟內部預覽模式");
      return;
    }

    showToast("已開啟「內部預覽測試模式」，正在開啟賣場...");
    window.open("/shop", "_blank", "noopener,noreferrer");
  }

  const visibleProducts =
    filterStatus === "all"
      ? products
      : products.filter((p) => p.status === filterStatus);

  const visibleProductIds = visibleProducts.map((p) => p.id);
  const isAllVisibleProductsSelected =
    visibleProductIds.length > 0 &&
    visibleProductIds.every((id) => selectedProductIds.includes(id));

  function toggleSelectProduct(id: string) {
    setSelectedProductIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAllVisibleProducts() {
    if (isAllVisibleProductsSelected) {
      setSelectedProductIds((prev) => prev.filter((id) => !visibleProductIds.includes(id)));
    } else {
      setSelectedProductIds((prev) => Array.from(new Set([...prev, ...visibleProductIds])));
    }
  }

  async function handleBatchUpdateProducts() {
    if (selectedProductIds.length === 0) {
      showToast("請先勾選要批次修改的商品");
      return;
    }

    const patch: Record<string, unknown> = {};
    const changedLabels: string[] = [];
    const untouchedLabels: string[] = [];

    if (batchPriceDraft.trim() !== "") {
      const p = Number.parseInt(batchPriceDraft.trim(), 10);
      if (Number.isFinite(p) && p >= 0) {
        patch.price = p;
        changedLabels.push(`售價 → NT$ ${p}`);
      }
    } else {
      untouchedLabels.push("售價");
    }

    if (batchOrigPriceDraft.trim() !== "") {
      const op = Number.parseInt(batchOrigPriceDraft.trim(), 10);
      if (Number.isFinite(op)) {
        patch.original_price = op > 0 ? op : null;
        changedLabels.push(op > 0 ? `原價刪除線 → NT$ ${op}` : "原價刪除線 → 清除");
      }
    } else {
      untouchedLabels.push("原價線");
    }

    if (batchStockDraft.trim() !== "") {
      const st = Number.parseInt(batchStockDraft.trim(), 10);
      if (Number.isFinite(st) && st >= 0) {
        patch.stock = st;
        changedLabels.push(`庫存數量 → 全部改為 ${st}`);
      }
    } else {
      untouchedLabels.push("庫存數量（各自保留原本張數）");
    }

    if (batchStatusDraft !== "") {
      patch.status = batchStatusDraft;
      changedLabels.push(`上架狀態 → ${STATUS_LABELS[batchStatusDraft]}`);
    } else {
      untouchedLabels.push("狀態");
    }

    if (batchCampaignDraft !== "__keep__") {
      patch.campaign_id = batchCampaignDraft || null;
      const campName =
        campaigns.find((c) => c.id === batchCampaignDraft)?.name ?? "不參與檔期";
      changedLabels.push(`所屬檔期 → ${campName}`);
    } else {
      untouchedLabels.push("所屬檔期");
    }

    if (batchDescDraft.trim() !== "") {
      patch.description = batchDescDraft.trim();
      const preview = batchDescDraft.trim().slice(0, 28);
      changedLabels.push(
        `商品說明 → 「${preview}${batchDescDraft.trim().length > 28 ? "..." : ""}」`
      );
    } else {
      untouchedLabels.push("商品說明");
    }

    if (batchShipWindowDraft.trim() !== "") {
      patch.estimated_ship_window = batchShipWindowDraft.trim();
      changedLabels.push(`預計出貨期 → 「${batchShipWindowDraft.trim()}」`);
    } else {
      untouchedLabels.push("預計出貨期");
    }

    if (batchCareNoteDraft.trim() !== "") {
      patch.care_note = batchCareNoteDraft.trim();
      changedLabels.push(`保養／張貼提醒 → 「${batchCareNoteDraft.trim()}」`);
    } else {
      untouchedLabels.push("保養提醒");
    }

    if (Object.keys(patch).length === 0) {
      showToast("請至少填寫一項要批次修改的欄位（其他留空不會被更動）");
      return;
    }

    const confirmText = [
      `確定要批次更新已勾選的 ${selectedProductIds.length} 款商品嗎？`,
      "",
      "【即將修改】",
      ...changedLabels.map((l) => `・${l}`),
      "",
      "【保持原樣、完全不動】",
      `・${untouchedLabels.join("、")}`,
    ].join("\n");

    if (!window.confirm(confirmText)) {
      return;
    }

    setBatchBusyText(`正在批次更新 ${selectedProductIds.length} 款商品...`);
    try {
      const { error } = await supabase
        .from("products")
        .update(patch)
        .in("id", selectedProductIds);

      if (error) {
        showToast(`批次更新失敗：${error.message}`);
        return;
      }

      setBatchPriceDraft("");
      setBatchOrigPriceDraft("");
      setBatchStockDraft("");
      setBatchStatusDraft("");
      setBatchCampaignDraft("__keep__");
      setBatchDescDraft("");
      setBatchShipWindowDraft("");
      setBatchCareNoteDraft("");
      showToast(`已完成！已批次更新 ${selectedProductIds.length} 款商品（未填欄位均維持原樣）`);
      await loadData();
    } finally {
      setBatchBusyText(null);
    }
  }

  async function handleBatchRotateCovers(angle: -45 | 45) {
    const targets = products.filter(
      (p) => selectedProductIds.includes(p.id) && p.images && p.images.length > 0
    );
    if (targets.length === 0) {
      showToast("已勾選的商品中沒有可旋轉的封面圖片");
      return;
    }

    const dirLabel = angle < 0 ? "左轉 45°" : "右轉 45°";
    if (
      !window.confirm(
        `確定要將已勾選的 ${targets.length} 款商品「第 1 張封面圖」全部${dirLabel}成白底正菱形嗎？\n（第 2、3 張實拍圖不會受影響）`
      )
    ) {
      return;
    }

    let okCount = 0;
    let failCount = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const p = targets[i];
        setBatchBusyText(`正在將第 ${i + 1} / ${targets.length} 款封面${dirLabel}：${p.title}`);
        try {
          const newCoverUrl = await rotateExistingImageToDiamond(supabase, p.images[0], angle);
          const nextImages = [newCoverUrl, ...p.images.slice(1)];
          const { error } = await supabase
            .from("products")
            .update({ images: nextImages })
            .eq("id", p.id);
          if (error) throw new Error(error.message);
          okCount += 1;
        } catch {
          failCount += 1;
        }
      }

      await loadData();
      showToast(
        failCount === 0
          ? `完成！已將 ${okCount} 款封面全部${dirLabel}成白底正菱形`
          : `已轉好 ${okCount} 款，有 ${failCount} 款失敗，可重新勾選重試`
      );
    } finally {
      setBatchBusyText(null);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] pb-24 print:bg-white print:pb-0">
      {/* 置頂手機單手操作 Header */}
      <header className="no-print sticky top-0 z-30 border-b border-[var(--line-soft)] bg-[var(--bg-canvas)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="min-w-0">
            <div className="hidden sm:block text-[10px] tracking-[0.2em] text-[var(--accent-camel)] uppercase">
              All Smiling · Mobile Admin
            </div>
            <div className="truncate font-editorial text-sm sm:text-base tracking-[0.08em] text-[var(--ink-main)]">
              兜笑了後台
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 text-xs">
            <button
              type="button"
              onClick={() => void handleEnterPreviewMode()}
              className="inline-flex min-h-[38px] items-center border border-[var(--ink-main)] bg-[var(--accent-butter)] px-2.5 sm:px-3 font-bold text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] transition cursor-pointer"
            >
              預覽草稿
            </button>
            <Link
              href="/shop"
              target="_blank"
              className="inline-flex min-h-[38px] items-center border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 sm:px-3 text-[var(--ink-main)] hover:border-[var(--ink-main)]"
            >
              看前台
            </Link>
            <button
              type="button"
              onClick={() => setPwOpen(true)}
              className="inline-flex min-h-[38px] items-center border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 sm:px-3 text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)] cursor-pointer"
            >
              改密碼
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm("確定要登出工作室後台嗎？")) {
                  void onSignOut();
                }
              }}
              className="inline-flex min-h-[38px] items-center border border-[var(--line-soft)] px-2.5 sm:px-3 text-[var(--ink-muted)] hover:border-[var(--ink-main)] hover:text-[var(--ink-main)] cursor-pointer"
            >
              登出
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="no-print fixed left-1/2 top-16 z-[60] w-[90vw] max-w-md -translate-x-1/2 bg-[var(--ink-main)] px-4 py-2.5 text-center text-xs tracking-[0.06em] text-[var(--bg-canvas)] shadow-md">
          {toast}
        </div>
      )}

      <div className="mx-auto max-w-4xl space-y-4 px-4 pt-4 sm:px-6 print:max-w-none print:p-0">
        {/* 極簡一行狀態膠囊（點開才展開暫停開關、公告與免運設定，不佔據手機首屏） */}
        <section className="no-print border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-block px-2.5 py-0.5 text-xs font-bold ${
                  settings?.is_paused
                    ? "bg-[var(--accent-cny)] text-white"
                    : "bg-[var(--accent-butter)] text-[var(--ink-main)]"
                }`}
              >
                {settings?.is_paused ? "暫停接單中" : "正常接單中"}
              </span>
              {settings && (
                <span className="text-[var(--ink-muted)]">
                  {settings.free_shipping_threshold === 0
                    ? "全館免運"
                    : settings.free_shipping_threshold >= 999999
                      ? "暫無免運"
                      : `滿 $${settings.free_shipping_threshold.toLocaleString("zh-TW")} 免運`}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setStorePanelOpen((prev) => !prev)}
              className="min-h-[36px] border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
            >
              {storePanelOpen ? "收起商店設定" : "商店設定（暫停／免運）"}
            </button>
          </div>

          {storePanelOpen && (
            <div className="space-y-4 border-t border-[var(--line-soft)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[var(--ink-muted)]">
                  登入帳號：<span className="text-[var(--ink-main)]">{adminEmail}</span>
                </div>
                {settings && (
                  <button
                    type="button"
                    onClick={() => void toggleStorePause()}
                    className={`min-h-[40px] rounded-full border px-4 py-1.5 text-xs tracking-[0.08em] transition cursor-pointer ${
                      settings.is_paused
                        ? "border-[var(--accent-cny)] bg-[var(--accent-cny)] text-white"
                        : "border-[var(--ink-main)] bg-[var(--accent-butter)] text-[var(--ink-main)]"
                    }`}
                  >
                    {settings.is_paused ? "目前：暫停接單（點此恢復）" : "目前：正常接單（點此暫停）"}
                  </button>
                )}
              </div>

          {settings && (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={pauseMessageDraft}
                  onChange={(e) => setPauseMessageDraft(e.target.value)}
                  placeholder="暫停接單時的前台公告文字..."
                  className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-3 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                />
                <button
                  type="button"
                  onClick={() => void savePauseMessage()}
                  className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-4 py-2 text-xs text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                >
                  儲存公告字句
                </button>
              </div>

              {/* 活動滿額免運與運費即時設定 */}
              <div className="border-t border-[var(--line-soft)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-[var(--ink-main)]">
                    目前運費設定：
                    <strong>
                      {settings.free_shipping_threshold === 0
                        ? "全館免運"
                        : settings.free_shipping_threshold >= 999999
                          ? "目前無滿額免運"
                          : `滿 NT$ ${settings.free_shipping_threshold.toLocaleString("zh-TW")} 免運`}
                    </strong>
                    <span className="ml-2 text-[var(--ink-muted)]">
                      （開放：
                      {(settings.enabled_shipping_methods && settings.enabled_shipping_methods.length > 0
                        ? settings.enabled_shipping_methods
                        : (["711_myship", "fami_good", "post"] as ShippingMethod[])
                      )
                        .map((m) => SHIPPING_METHOD_LABELS[m])
                        .join("、")}
                      ｜單品上限 {settings.max_qty_per_item} 件・整單上限{" "}
                      {settings.max_total_qty_per_order} 件）
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShippingEditorOpen((prev) => !prev)}
                    className="border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--ink-main)] hover:bg-[var(--accent-butter)] cursor-pointer"
                  >
                    {shippingEditorOpen ? "收起設定" : "修改取貨／運費／下單上限"}
                  </button>
                </div>

                {shippingEditorOpen && (
                  <div className="mt-3 space-y-3 border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-3.5 text-xs">
                    <div className="space-y-1.5 border-b border-[var(--line-soft)] pb-3">
                      <div className="font-bold text-[var(--ink-main)]">
                        開放取貨方式（可依每次開賣隨時開關，至少保留 1 種）
                      </div>
                      <div className="flex flex-wrap gap-3 pt-1">
                        {(["711_myship", "fami_good", "post"] as ShippingMethod[]).map((method) => (
                          <label
                            key={method}
                            className="inline-flex min-h-[36px] items-center gap-2 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-1.5 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={enabledShippingDraft.includes(method)}
                              onChange={() => toggleShippingMethodDraft(method)}
                            />
                            <span className="text-[var(--ink-main)]">
                              {SHIPPING_METHOD_LABELS[method]}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <span className="text-[var(--ink-muted)] self-center mr-1">活動快選：</span>
                      {[
                        { label: "全館免運 ($0)", value: "0" },
                        { label: "滿 $800 免運", value: "800" },
                        { label: "滿 $1000 免運", value: "1000" },
                        { label: "滿 $1500 免運", value: "1500" },
                        { label: "暫不免運", value: "999999" },
                      ].map((preset) => (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => setFreeThresholdDraft(preset.value)}
                          className="border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs hover:border-[var(--ink-main)] cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <label className="space-y-1">
                        <span className="block text-[var(--ink-main)]">滿額免運門檻</span>
                        <input
                          type="number"
                          min={0}
                          value={freeThresholdDraft}
                          onChange={(e) => setFreeThresholdDraft(e.target.value)}
                          className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[var(--ink-main)]">7-11 賣貨便運費</span>
                        <input
                          type="number"
                          min={0}
                          value={fee711Draft}
                          onChange={(e) => setFee711Draft(e.target.value)}
                          className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[var(--ink-main)]">全家好賣+運費</span>
                        <input
                          type="number"
                          min={0}
                          value={feeFamiDraft}
                          onChange={(e) => setFeeFamiDraft(e.target.value)}
                          className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[var(--ink-main)]">郵寄包裹運費</span>
                        <input
                          type="number"
                          min={0}
                          value={feePostDraft}
                          onChange={(e) => setFeePostDraft(e.target.value)}
                          className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm"
                        />
                      </label>
                    </div>

                    <div className="space-y-2 border-t border-[var(--line-soft)] pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[var(--ink-main)]">
                          單筆下單件數上限（大戶客製可調高；個別商品有設限購如地墊 1 個仍優先套用）
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <span className="self-center mr-1 text-[var(--ink-muted)]">快選：</span>
                        {[
                          { label: "防掃貨 (單品20 / 整單50)", item: "20", total: "50" },
                          { label: "大戶友善 (單品50 / 整單100)", item: "50", total: "100" },
                          { label: "團購大單 (單品100 / 整單200)", item: "100", total: "200" },
                        ].map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => {
                              setMaxQtyPerItemDraft(p.item);
                              setMaxTotalQtyDraft(p.total);
                            }}
                            className="border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs hover:border-[var(--ink-main)] cursor-pointer"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="space-y-1">
                          <span className="block text-[var(--ink-main)]">單一商品單筆上限（件）</span>
                          <input
                            type="number"
                            min={1}
                            value={maxQtyPerItemDraft}
                            onChange={(e) => setMaxQtyPerItemDraft(e.target.value)}
                            className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[var(--ink-main)]">整筆訂單總件數上限（件）</span>
                          <input
                            type="number"
                            min={1}
                            value={maxTotalQtyDraft}
                            onChange={(e) => setMaxTotalQtyDraft(e.target.value)}
                            className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void saveShippingSettings()}
                        className="rounded-full bg-[var(--ink-main)] px-5 py-1.5 text-xs text-[var(--bg-canvas)] cursor-pointer"
                      >
                        儲存商店設定（取貨／運費／上限）
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
            </div>
          )}
        </section>

        {/* 四分頁切換：訂單管理 / 檔期結單 / 備料總覽 / 商品庫存 */}
        <div className="no-print grid grid-cols-2 gap-1 sm:grid-cols-4 border border-[var(--line-soft)] bg-[var(--bg-surface)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={`min-h-[40px] py-2 tracking-[0.04em] transition cursor-pointer ${
              activeTab === "orders"
                ? "bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-main)]"
            }`}
          >
            訂單管理
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("campaigns")}
            className={`min-h-[40px] py-2 tracking-[0.04em] transition cursor-pointer ${
              activeTab === "campaigns"
                ? "bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-main)]"
            }`}
          >
            檔期結單 ({campaigns.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("prep")}
            className={`min-h-[40px] py-2 tracking-[0.04em] transition cursor-pointer ${
              activeTab === "prep"
                ? "bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-main)]"
            }`}
          >
            備料總覽
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("products")}
            className={`min-h-[40px] py-2 tracking-[0.04em] transition cursor-pointer ${
              activeTab === "products"
                ? "bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-main)]"
            }`}
          >
            商品庫存 ({products.length})
          </button>
        </div>

        {activeTab === "orders" ? (
          <OrdersManager supabase={supabase} settings={settings} showToast={showToast} />
        ) : activeTab === "campaigns" ? (
          <CampaignManager
            supabase={supabase}
            campaigns={campaigns}
            settings={settings}
            onCampaignsChanged={loadData}
            showToast={showToast}
          />
        ) : activeTab === "prep" ? (
          <PrepSummaryManager supabase={supabase} products={products} showToast={showToast} />
        ) : (
        /* 商品管理操作列 */
        <section className="no-print space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-editorial text-lg tracking-[0.1em] text-[var(--ink-main)]">
              商品列表（{visibleProducts.length}）
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setBulkOpen(true)}
                className="rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-4 py-2 text-xs font-bold tracking-[0.1em] text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] transition cursor-pointer"
              >
                ＋ 批次多款上架（一次選多圖）
              </button>
              <button
                type="button"
                onClick={openNewProduct}
                className="rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] px-5 py-2 text-xs tracking-[0.14em] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
              >
                ＋ 新增單件商品
              </button>
            </div>
          </div>

          {/* 狀態快速篩選 */}
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(["all", "in_stock", "preorder", "draft", "sold_out", "archive", "hidden"] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`border px-3 py-1 transition cursor-pointer ${
                    filterStatus === st
                      ? "border-[var(--ink-main)] bg-[var(--ink-main)] text-[var(--bg-canvas)]"
                      : "border-[var(--line-soft)] bg-[var(--bg-surface)] text-[var(--ink-muted)]"
                  }`}
                >
                  {st === "all" ? "全部" : STATUS_LABELS[st]}
                </button>
              )
            )}
          </div>

          {/* 多選快速全選列 */}
          {!loading && visibleProducts.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs">
              <label className="inline-flex min-h-[34px] items-center gap-2 cursor-pointer text-[var(--ink-main)]">
                <input
                  type="checkbox"
                  checked={isAllVisibleProductsSelected}
                  onChange={toggleSelectAllVisibleProducts}
                  className="h-4 w-4 cursor-pointer"
                />
                <span className="font-bold">
                  {isAllVisibleProductsSelected
                    ? `已全選目前列表（${visibleProducts.length} 款）`
                    : `本頁全選（共 ${visibleProducts.length} 款）`}
                </span>
              </label>
              {selectedProductIds.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[var(--accent-camel)]">
                    已勾選 {selectedProductIds.length} 款
                  </span>
                  <button
                    type="button"
                    disabled={Boolean(batchBusyText)}
                    onClick={() => setSelectedProductIds([])}
                    className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
                  >
                    取消勾選
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 多選批次操作面板（批次改售價／原價／庫存／狀態／檔期＋批次轉 45° 菱形） */}
          {selectedProductIds.length > 0 && (
            <div className="border-2 border-[var(--ink-main)] bg-[var(--accent-butter)]/35 p-4 space-y-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-soft)] pb-2.5">
                <span className="font-bold text-sm text-[var(--ink-main)]">
                  多選批次修改（已勾選 {selectedProductIds.length} 款）
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(batchBusyText)}
                    onClick={() => void handleBatchRotateCovers(-45)}
                    className="min-h-[34px] border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3 py-1 font-bold text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
                  >
                    封面全部左轉 45° 菱形
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(batchBusyText)}
                    onClick={() => void handleBatchRotateCovers(45)}
                    className="min-h-[34px] border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3 py-1 font-bold text-[var(--ink-main)] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] disabled:opacity-40 cursor-pointer"
                  >
                    封面全部右轉 45° 菱形
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[var(--ink-main)]">改售價（留空不改）</span>
                  <input
                    type="number"
                    min={0}
                    disabled={Boolean(batchBusyText)}
                    value={batchPriceDraft}
                    onChange={(e) => setBatchPriceDraft(e.target.value)}
                    placeholder="例：100"
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-sm outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[var(--ink-main)]">改原價線（0=清除）</span>
                  <input
                    type="number"
                    min={0}
                    disabled={Boolean(batchBusyText)}
                    value={batchOrigPriceDraft}
                    onChange={(e) => setBatchOrigPriceDraft(e.target.value)}
                    placeholder="留空不改"
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-sm outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[var(--ink-main)]">改庫存（留空不改）</span>
                  <input
                    type="number"
                    min={0}
                    disabled={Boolean(batchBusyText)}
                    value={batchStockDraft}
                    onChange={(e) => setBatchStockDraft(e.target.value)}
                    placeholder="例：50"
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-sm outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[var(--ink-main)]">改狀態</span>
                  <select
                    disabled={Boolean(batchBusyText)}
                    value={batchStatusDraft}
                    onChange={(e) => setBatchStatusDraft(e.target.value as "" | ProductStatus)}
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs outline-none"
                  >
                    <option value="">不變更</option>
                    {(Object.keys(STATUS_LABELS) as ProductStatus[]).map((k) => (
                      <option key={k} value={k}>
                        {STATUS_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2 sm:col-span-1 space-y-1">
                  <span className="block text-[11px] text-[var(--ink-main)]">改所屬檔期</span>
                  <select
                    disabled={Boolean(batchBusyText)}
                    value={batchCampaignDraft}
                    onChange={(e) => setBatchCampaignDraft(e.target.value)}
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs outline-none"
                  >
                    <option value="__keep__">不變更</option>
                    <option value="">不參與檔期</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-2.5 border-t border-[var(--line-soft)] pt-2.5">
                <label className="block space-y-1">
                  <span className="block text-[11px] font-bold text-[var(--ink-main)]">
                    批次改商品說明／介紹（留空不改；只填這格時，每款原本的 100／200 庫存與售價完全不會動）
                  </span>
                  <textarea
                    rows={3}
                    disabled={Boolean(batchBusyText)}
                    value={batchDescDraft}
                    onChange={(e) => setBatchDescDraft(e.target.value)}
                    placeholder="留空不改。若要一次更新這批斗方的尺寸、材質、介紹，直接貼在這裡..."
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs leading-relaxed outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[var(--ink-main)]">
                      批次改預計出貨期（留空不改）
                    </span>
                    <input
                      type="text"
                      disabled={Boolean(batchBusyText)}
                      value={batchShipWindowDraft}
                      onChange={(e) => setBatchShipWindowDraft(e.target.value)}
                      placeholder="例：結單後 7–10 工作天寄出"
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs outline-none"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[var(--ink-main)]">
                      批次改保養／張貼提醒（留空不改）
                    </span>
                    <input
                      type="text"
                      disabled={Boolean(batchBusyText)}
                      value={batchCareNoteDraft}
                      onChange={(e) => setBatchCareNoteDraft(e.target.value)}
                      placeholder="例：建議使用無痕膠帶張貼"
                      className="w-full border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs outline-none"
                    />
                  </label>
                </div>
              </div>

              {batchBusyText && (
                <div className="border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-3 py-2 font-bold text-[var(--ink-main)]">
                  {batchBusyText}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={Boolean(batchBusyText)}
                  onClick={() => void handleBatchUpdateProducts()}
                  className="min-h-[38px] rounded-full bg-[var(--ink-main)] px-5 py-1.5 font-bold text-[var(--bg-canvas)] hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  一鍵套用到已選 {selectedProductIds.length} 款（僅改已填欄位）
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="border border-[var(--line-soft)] bg-[var(--bg-surface)]">
              <SmilingLoader label="正在整理商品清單" compact />
            </div>
          ) : visibleProducts.length === 0 ? (
            <div className="border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] py-12 text-center text-xs text-[var(--ink-muted)]">
              目前沒有符合條件的商品，點右上角「＋ 新增商品」開始上架！
            </div>
          ) : (
            <div className="space-y-3">
              {visibleProducts.map((p) => {
                const isPicked = selectedProductIds.includes(p.id);
                return (
                <article
                  key={p.id}
                  className={`border bg-[var(--bg-surface)] p-4 space-y-3 ${
                    isPicked ? "border-[var(--ink-main)] ring-1 ring-[var(--ink-main)]" : "border-[var(--line-soft)]"
                  }`}
                >
                  <div className="flex gap-3">
                    <label className="inline-flex h-10 w-8 -ml-1.5 shrink-0 items-center justify-center self-center cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label={`選取商品 ${p.title}`}
                        checked={isPicked}
                        onChange={() => toggleSelectProduct(p.id)}
                        className="h-5 w-5 cursor-pointer"
                      />
                    </label>
                    <div className="relative h-20 w-20 shrink-0 overflow-hidden border border-[var(--line-soft)] bg-[var(--bg-band)]/60">
                      {p.images[0] ? (
                        <Image
                          src={p.images[0]}
                          alt={p.title}
                          fill
                          sizes="80px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[10px] text-[var(--ink-muted)]">
                          無圖
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold tracking-[0.08em] text-[var(--accent-camel)]">
                          {getCategoryLabel(p.category)}
                        </span>
                        <select
                          aria-label={`切換 ${p.title} 狀態`}
                          value={p.status}
                          onChange={(e) =>
                            void quickStatusChange(p, e.target.value as ProductStatus)
                          }
                          className="border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--ink-main)] outline-none"
                        >
                          {(Object.keys(STATUS_LABELS) as ProductStatus[]).map((key) => (
                            <option key={key} value={key}>
                              {STATUS_LABELS[key]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <h3 className="truncate font-editorial text-sm tracking-[0.06em] text-[var(--ink-main)]">
                        {p.title}
                      </h3>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
                          <span className="font-medium text-[var(--ink-main)]">
                            NT$ {p.price.toLocaleString("zh-TW")}
                          </span>
                          {p.original_price && p.original_price > p.price && (
                            <span className="text-[11px] text-[var(--ink-muted)] line-through">
                              NT$ {p.original_price.toLocaleString("zh-TW")}
                            </span>
                          )}
                          {p.max_qty_per_order && p.max_qty_per_order > 0 && (
                            <span className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-1.5 py-0.5 text-[10px] text-[var(--accent-cny)]">
                              限購 {p.max_qty_per_order}
                            </span>
                          )}
                        </div>

                        {/* 單手快速調庫存 − / ＋ */}
                        <div className="inline-flex items-center border border-[var(--line-soft)] bg-[var(--bg-canvas)] text-xs">
                          <button
                            type="button"
                            aria-label="減少庫存"
                            onClick={() => void adjustStock(p, -1)}
                            className="px-2.5 py-1 text-[var(--ink-main)] hover:bg-[var(--bg-band)] cursor-pointer"
                          >
                            −
                          </button>
                          <span className="min-w-[3.2rem] text-center text-[11px] text-[var(--ink-main)]">
                            庫存 {p.stock}
                          </span>
                          <button
                            type="button"
                            aria-label="增加庫存"
                            onClick={() => void adjustStock(p, 1)}
                            className="px-2.5 py-1 text-[var(--ink-main)] hover:bg-[var(--bg-band)] cursor-pointer"
                          >
                            ＋
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 快捷動作列 */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line-soft)]/70 pt-3 text-[11px]">
                    <button
                      type="button"
                      onClick={() => openEditProduct(p)}
                      className="border border-[var(--line-soft)] px-3 py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                    >
                      編輯
                    </button>
                    <button
                      type="button"
                      onClick={() => void duplicateProduct(p)}
                      className="border border-[var(--line-soft)] px-3 py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                    >
                      複製商品
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyProductUrl(p.slug)}
                      className="border border-[var(--line-soft)] px-3 py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] cursor-pointer"
                    >
                      複製分享連結
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteProduct(p)}
                      className="ml-auto text-[var(--ink-muted)] hover:text-[var(--accent-cny)] cursor-pointer"
                    >
                      刪除
                    </button>
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </section>
        )}
      </div>

      {/* 批次多款上架視窗（一次全選多張照片，自動壓縮去定位） */}
      {bulkOpen && (
        <BulkUploadProductsModal
          supabase={supabase}
          availableCategories={availableCategories}
          campaigns={campaigns}
          onClose={() => setBulkOpen(false)}
          onCompleted={loadData}
          showToast={showToast}
        />
      )}

      {/* 修改密碼小彈窗 */}
      {pwOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="w-full max-w-sm border border-[var(--line-soft)] bg-[var(--bg-canvas)] p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-2.5">
              <h3 className="font-editorial text-sm tracking-[0.12em] text-[var(--ink-main)]">
                修改管理員登入密碼
              </h3>
              <button
                type="button"
                aria-label="關閉視窗"
                onClick={() => setPwOpen(false)}
                className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-[var(--ink-main)]">新密碼（至少 6 碼）</label>
              <input
                type="password"
                minLength={6}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent-camel)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 text-xs">
              <button
                type="button"
                onClick={() => setPwOpen(false)}
                className="border border-[var(--line-soft)] px-4 py-1.5 text-[var(--ink-muted)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={pwSaving}
                className="rounded-full bg-[var(--ink-main)] px-5 py-1.5 text-[var(--bg-canvas)] disabled:opacity-50 cursor-pointer"
              >
                {pwSaving ? "更新中..." : "確認修改"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 新增／編輯商品彈窗（手機 dvh + 底部固定儲存列 + Safe-Area） */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
          <form
            onSubmit={(e) => void handleSaveProduct(e)}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto border border-[var(--line-soft)] bg-[var(--bg-canvas)] px-5 pt-5 sm:px-6 sm:pt-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-3">
              <h3 className="font-editorial text-base tracking-[0.1em] text-[var(--ink-main)]">
                {form.id ? "編輯商品" : "新增商品"}
              </h3>
              <button
                type="button"
                aria-label="關閉視窗"
                onClick={() => setEditorOpen(false)}
                className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-main)] cursor-pointer"
              >
                <IconClose className="h-4 w-4" />
              </button>
            </div>

            {/* 圖片上傳區（自動轉 WebP ＋ 移除 EXIF GPS） */}
            <div className="space-y-2">
              <label className="block text-xs tracking-[0.1em] text-[var(--ink-main)]">
                商品實拍圖（上傳前自動壓縮 WebP 並移除 GPS 定位）
              </label>
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={uploading}
                onChange={(e) => void handleImageFiles(e)}
                className="block w-full border border-dashed border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-3 text-xs text-[var(--ink-muted)] file:mr-3 file:border-0 file:bg-[var(--ink-main)] file:px-3 file:py-1.5 file:text-xs file:text-[var(--bg-canvas)]"
              />
              {uploading && (
                <p className="text-[11px] text-[var(--accent-camel)]">
                  正在壓縮並移除 EXIF 定位資訊上傳中...
                </p>
              )}
              {form.images.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-3">
                  {form.images.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      className="border border-[var(--line-soft)] bg-white p-1.5 space-y-1.5"
                    >
                      <div className="relative aspect-square overflow-hidden bg-white">
                        <Image src={url} alt={`預覽 ${idx + 1}`} fill sizes="140px" className="object-cover" />
                        {idx === 0 && (
                          <span className="absolute left-1 top-1 bg-[var(--ink-main)]/85 px-1.5 py-0.5 text-[10px] text-white">
                            封面
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => removeImageAt(idx)}
                          className="absolute right-1 top-1 bg-[var(--ink-main)]/80 px-1.5 py-0.5 text-[10px] text-white cursor-pointer"
                        >
                          刪
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => void handleRotateImageDiamond(idx, -45)}
                          className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-canvas)] py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] disabled:opacity-40 cursor-pointer"
                        >
                          左轉45°菱形
                        </button>
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => void handleRotateImageDiamond(idx, 45)}
                          className="flex-1 border border-[var(--line-soft)] bg-[var(--bg-canvas)] py-1 text-[var(--ink-main)] hover:border-[var(--ink-main)] disabled:opacity-40 cursor-pointer"
                        >
                          右轉45°菱形
                        </button>
                        {idx > 0 && (
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => makeCoverImage(idx)}
                            className="w-full border border-[var(--ink-main)] bg-[var(--accent-butter)]/70 py-1 font-bold text-[var(--ink-main)] cursor-pointer"
                          >
                            設為封面
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">商品名稱 *</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="例：2027 斗方春聯・天天兜笑著"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent-camel)]"
                />
              </div>

              <div className="sm:col-span-2 space-y-2">
                <label className="block text-xs text-[var(--ink-main)]">
                  商品分類（可選現有分類，或在下方直接新增自訂分類）
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                  >
                    {Array.from(new Set([...availableCategories, form.category])).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="輸入新分類（如 彌月禮盒）"
                      className="flex-1 min-w-0 border border-[var(--line-soft)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddCustomCategory()}
                      className="shrink-0 border border-[var(--ink-main)] bg-[var(--accent-butter)] px-3 py-2 text-xs text-[var(--ink-main)] cursor-pointer"
                    >
                      ＋新增
                    </button>
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs text-[var(--ink-main)]">
                  所屬檔期（選了檔期即自動啟用「同手機持續加單・到貨統一結單」）
                </label>
                <select
                  value={form.campaign_id}
                  onChange={(e) => setForm({ ...form, campaign_id: e.target.value })}
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                >
                  <option value="">不參與檔期（一般單筆結帳出貨）</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}（{CAMPAIGN_STATUS_LABELS[c.status]}）
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs text-[var(--ink-main)]">
                  商品標籤 / Tip（多個請用逗號或空白隔開，可標記特色或包材尺寸）
                </label>
                <input
                  type="text"
                  value={form.tagsText}
                  onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                  placeholder="例：2027馬年, 限量現貨, 彌月禮, 小紙箱"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">狀態</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm({ ...form, status: e.target.value as ProductStatus })
                  }
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                >
                  {(Object.keys(STATUS_LABELS) as ProductStatus[]).map((k) => (
                    <option key={k} value={k}>
                      {STATUS_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">售價／首賣價（NT$）*</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-sm outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">
                  定價／原價（選填，填了會顯示刪除線）
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.original_price}
                  onChange={(e) => setForm({ ...form, original_price: e.target.value })}
                  placeholder="例：499（留空不顯示）"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-sm outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">庫存數量 *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-sm outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">
                  單筆限購數量（選填，例：地墊填 1）
                </label>
                <input
                  type="number"
                  min={1}
                  value={form.max_qty_per_order}
                  onChange={(e) => setForm({ ...form, max_qty_per_order: e.target.value })}
                  placeholder="留空不特別限制"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-sm outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">網址代碼（留空自動產生）</label>
                <input
                  type="text"
                  value={form.slug}
                  onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  placeholder="例：cny-2027-smile"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">預計出貨期</label>
                <input
                  type="text"
                  value={form.estimated_ship_window}
                  onChange={(e) => setForm({ ...form, estimated_ship_window: e.target.value })}
                  placeholder="例：下單確認後 3–5 個工作天"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">商品說明</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="材質、尺寸、手作細節說明..."
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="block text-xs text-[var(--ink-main)]">保養方式（選填）</label>
                <input
                  type="text"
                  value={form.care_note}
                  onChange={(e) => setForm({ ...form, care_note: e.target.value })}
                  placeholder="例：布藝建議手洗陰乾，避免烘乾"
                  className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1 text-xs text-[var(--ink-main)]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_featured}
                    onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                  />
                  <span>設為首頁主打</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allow_custom_note}
                    onChange={(e) => setForm({ ...form, allow_custom_note: e.target.checked })}
                  />
                  <span>開啟客製化備註欄</span>
                </label>
              </div>

              {form.allow_custom_note && (
                <div className="sm:col-span-2 space-y-3 border border-[var(--accent-camel)]/50 bg-[var(--bg-band)]/45 p-3.5 text-xs">
                  <div className="font-bold tracking-[0.06em] text-[var(--ink-main)]">
                    此商品專屬客製化設定
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="block text-[11px] text-[var(--ink-main)]">
                        客製化欄位標題（留空顯示「客製化備註」）
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={form.custom_note_label}
                        onChange={(e) => setForm({ ...form, custom_note_label: e.target.value })}
                        placeholder="例：錢進「誰」家（請填寫姓氏）"
                        className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] text-[var(--ink-main)]">
                        輸入框提示範例（選填）
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={form.custom_note_placeholder}
                        onChange={(e) =>
                          setForm({ ...form, custom_note_placeholder: e.target.value })
                        }
                        placeholder="例：請填寫姓氏，如：陳、林、王"
                        className="w-full border border-[var(--line-soft)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent-camel)]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-5 pt-0.5 text-[var(--ink-main)]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.custom_note_required}
                        onChange={(e) =>
                          setForm({ ...form, custom_note_required: e.target.checked })
                        }
                      />
                      <span>設為必填（未填寫不可加入購物提籃）</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.custom_note_per_item}
                        onChange={(e) =>
                          setForm({ ...form, custom_note_per_item: e.target.checked })
                        }
                      />
                      <span>多件各自填寫（例：買 5 張自動展開第 1～5 件輸入框）</span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {formError && (
              <div className="border border-[var(--accent-cny)]/40 bg-[#FAF1F0] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--accent-cny)]">
                {formError}
              </div>
            )}

            <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-[var(--line-soft)] bg-[var(--bg-canvas)] pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="min-h-[42px] border border-[var(--line-soft)] px-4 py-2 text-[var(--ink-muted)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || uploading}
                className="min-h-[42px] rounded-full border border-[var(--ink-main)] bg-[var(--ink-main)] px-6 py-2 tracking-[0.14em] text-[var(--bg-canvas)] disabled:opacity-50 cursor-pointer"
              >
                {saving ? "儲存中..." : "儲存商品"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
