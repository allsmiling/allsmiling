"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BRAND, NAV_LINKS } from "@/lib/constants";
import { IconBag, IconClose, IconMenu } from "@/components/Icons";
import { useCart } from "@/components/CartProvider";

export function SiteHeader() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const { totalCount, openDrawer } = useCart();

  // /admin 擁有獨立極簡後台介面，不顯示前台導覽列
  if (pathname?.startsWith("/admin")) {
    return null;
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line-soft)] bg-[var(--bg-canvas)]/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-3 group" onClick={() => setMenuOpen(false)}>
          <div className="relative h-9 w-9 overflow-hidden rounded-full border border-[var(--line-soft)] bg-[var(--accent-sun)] p-0.5">
            <Image
              src="/images/logo.jpg"
              alt={`${BRAND.nameZh} ${BRAND.nameEn}`}
              fill
              sizes="36px"
              className="object-contain p-0.5"
              priority
            />
          </div>
          <div className="leading-tight">
            <div className="font-editorial text-sm tracking-[0.16em] text-[var(--ink-main)]">
              {BRAND.nameZh}
            </div>
            <div className="text-[10px] tracking-[0.22em] text-[var(--ink-muted)] uppercase">
              {BRAND.nameEn}
            </div>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav aria-label="主要導覽" className="hidden md:flex items-center gap-7">
          {NAV_LINKS.map((item) => {
            const active =
              pathname === item.href || pathname?.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative py-1 text-xs tracking-[0.14em] transition-colors ${
                  active
                    ? "text-[var(--ink-main)] font-medium"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink-main)]"
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-0.5 h-[1.5px] bg-[var(--accent-camel)]" />
                )}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={openDrawer}
            aria-label="開啟購物提籃"
            className="inline-flex items-center gap-2 rounded-full border border-[var(--ink-main)] px-3.5 py-1.5 text-xs tracking-[0.12em] text-[var(--ink-main)] transition hover:bg-[var(--accent-butter)] cursor-pointer"
          >
            <IconBag className="h-3.5 w-3.5" />
            <span>提籃{totalCount > 0 ? ` (${totalCount})` : ""}</span>
          </button>
        </nav>

        {/* Mobile Menu Trigger (44x44px touch targets) */}
        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={openDrawer}
            aria-label="開啟購物提籃"
            className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line-soft)] text-[var(--ink-main)] cursor-pointer"
          >
            <IconBag className="h-4 w-4" />
            {totalCount > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--ink-main)] px-1 text-[10px] text-[var(--bg-canvas)]">
                {totalCount}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label={menuOpen ? "關閉選單" : "開啟選單"}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-11 w-11 items-center justify-center border border-[var(--line-soft)] text-[var(--ink-main)] cursor-pointer"
          >
            {menuOpen ? <IconClose className="h-4 w-4" /> : <IconMenu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {menuOpen && (
        <div className="border-t border-[var(--line-soft)] bg-[var(--bg-canvas)] px-6 py-6 md:hidden">
          <nav className="flex flex-col gap-4">
            {NAV_LINKS.map((item, idx) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="flex items-baseline justify-between border-b border-[var(--line-soft)]/70 pb-3 text-sm tracking-[0.12em] text-[var(--ink-main)]"
              >
                <span>
                  <span className="mr-3 text-[10px] tracking-[0.2em] text-[var(--accent-camel)]">
                    0{idx + 1}
                  </span>
                  {item.label}
                </span>
                <span className="text-[10px] tracking-[0.2em] text-[var(--ink-muted)] uppercase">
                  {item.en}
                </span>
              </Link>
            ))}
          </nav>
        </div>
      )}
    </header>
  );
}
