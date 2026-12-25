"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ProductStatus, ShippingMethod } from "@/types/shop";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export interface ShippingConfig {
  freeShippingThreshold: number;
  fee711: number;
  feeFami: number;
  feePost: number;
  enabledShippingMethods: ShippingMethod[];
}

const ALL_SHIPPING_METHODS: ShippingMethod[] = ["711_myship", "fami_good", "post"];

const DEFAULT_SHIPPING_CONFIG: ShippingConfig = {
  freeShippingThreshold: 1500,
  fee711: 38,
  feeFami: 39,
  feePost: 80,
  enabledShippingMethods: ALL_SHIPPING_METHODS,
};

export interface CartItem {
  productId: string;
  slug: string;
  title: string;
  price: number;
  maxStock: number;
  maxQtyPerOrder?: number | null;
  status: Extract<ProductStatus, "in_stock" | "preorder">;
  image: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  quantity: number;
  customNote: string;
  customNotePerItem?: boolean;
}

function getEffectiveCap(maxStock: number, maxQtyPerOrder?: number | null): number {
  if (typeof maxQtyPerOrder === "number" && maxQtyPerOrder > 0) {
    return Math.min(maxStock, maxQtyPerOrder);
  }
  return maxStock;
}

interface CartContextValue {
  items: CartItem[];
  drawerOpen: boolean;
  totalCount: number;
  subtotal: number;
  shippingConfig: ShippingConfig;
  openDrawer: () => void;
  closeDrawer: () => void;
  sheepTriggerId: number;
  triggerSheepCelebration: () => void;
  addItem: (item: Omit<CartItem, "quantity" | "customNote">, qty?: number, customNote?: string) => void;
  updateQuantity: (productId: string, customNote: string, quantity: number) => void;
  removeItem: (productId: string, customNote: string) => void;
  clearCart: () => void;
}

const STORAGE_KEY = "all_smiling_cart_v1";
const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheepTriggerId, setSheepTriggerId] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [shippingConfig, setShippingConfig] = useState<ShippingConfig>(DEFAULT_SHIPPING_CONFIG);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void supabase
      .from("store_settings")
      .select(
        "free_shipping_threshold, shipping_fee_711, shipping_fee_fami, shipping_fee_post, enabled_shipping_methods"
      )
      .eq("id", 1)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        const rawMethods = Array.isArray(data.enabled_shipping_methods)
          ? (data.enabled_shipping_methods.filter((m): m is ShippingMethod =>
              ALL_SHIPPING_METHODS.includes(m as ShippingMethod)
            ) as ShippingMethod[])
          : ALL_SHIPPING_METHODS;
        setShippingConfig({
          freeShippingThreshold:
            typeof data.free_shipping_threshold === "number"
              ? data.free_shipping_threshold
              : 1500,
          fee711: typeof data.shipping_fee_711 === "number" ? data.shipping_fee_711 : 38,
          feeFami: typeof data.shipping_fee_fami === "number" ? data.shipping_fee_fami : 39,
          feePost: typeof data.shipping_fee_post === "number" ? data.shipping_fee_post : 80,
          enabledShippingMethods:
            rawMethods.length > 0 ? rawMethods : ALL_SHIPPING_METHODS,
        });
      });
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CartItem[];
        if (Array.isArray(parsed)) {
          setItems(parsed);
        }
      }
    } catch {
      // ignore corrupted storage
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore quota error
    }
  }, [items, hydrated]);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const triggerSheepCelebration = useCallback(() => {
    setSheepTriggerId((prev) => prev + 1);
  }, []);

  const addItem = useCallback(
    (
      incoming: Omit<CartItem, "quantity" | "customNote">,
      qty = 1,
      customNote = ""
    ) => {
      const normalizedNote = customNote.trim();
      setItems((prev) => {
        const idx = prev.findIndex(
          (i) => i.productId === incoming.productId && i.customNote === normalizedNote
        );
        const cap = getEffectiveCap(incoming.maxStock, incoming.maxQtyPerOrder);
        if (idx >= 0) {
          const updated = [...prev];
          const nextQty = Math.min(cap, updated[idx].quantity + Math.max(1, qty));
          updated[idx] = {
            ...updated[idx],
            quantity: nextQty,
            maxStock: incoming.maxStock,
            maxQtyPerOrder: incoming.maxQtyPerOrder ?? null,
          };
          return updated;
        }
        return [
          ...prev,
          {
            ...incoming,
            maxQtyPerOrder: incoming.maxQtyPerOrder ?? null,
            quantity: Math.min(cap, Math.max(1, qty)),
            customNote: normalizedNote,
          },
        ];
      });
      setDrawerOpen(true);
    },
    []
  );

  const updateQuantity = useCallback(
    (productId: string, customNote: string, quantity: number) => {
      setItems((prev) =>
        prev
          .map((item) => {
            if (item.productId !== productId || item.customNote !== customNote) {
              return item;
            }
            const cap = getEffectiveCap(item.maxStock, item.maxQtyPerOrder);
            const nextQty = Math.min(cap, quantity);
            return { ...item, quantity: nextQty };
          })
          .filter((item) => item.quantity > 0)
      );
    },
    []
  );

  const removeItem = useCallback((productId: string, customNote: string) => {
    setItems((prev) =>
      prev.filter(
        (item) => !(item.productId === productId && item.customNote === customNote)
      )
    );
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const totalCount = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [items]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      drawerOpen,
      totalCount,
      subtotal,
      shippingConfig,
      openDrawer,
      closeDrawer,
      sheepTriggerId,
      triggerSheepCelebration,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [
      items,
      drawerOpen,
      totalCount,
      subtotal,
      shippingConfig,
      openDrawer,
      closeDrawer,
      sheepTriggerId,
      triggerSheepCelebration,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used within CartProvider");
  }
  return ctx;
}
