"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BRAND, NAV_LINKS } from "@/lib/constants";
import { IconInstagram, IconLine, IconThreads } from "@/components/Icons";

export function SiteFooter() {
  const pathname = usePathname();

  // /admin 擁有獨立後台版面；前台頁尾嚴禁出現任何管理後台入口
  if (pathname?.startsWith("/admin")) {
    return null;
  }

  return (
    <footer className="mt-24 border-t border-[var(--line-soft)] bg-[var(--bg-band)]/65">
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-5 space-y-3">
            <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
              {BRAND.verticalMark}
            </div>
            <div className="font-editorial text-lg tracking-[0.16em] text-[var(--ink-main)]">
              {BRAND.nameZh} {BRAND.nameEn}
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-[var(--ink-muted)]">
              {BRAND.tagline}
            </p>
          </div>

          <div className="md:col-span-4 space-y-3">
            <div className="text-[10px] tracking-[0.22em] text-[var(--ink-muted)] uppercase">
              Directory
            </div>
            <ul className="grid grid-cols-2 gap-y-2.5 text-xs tracking-[0.1em] text-[var(--ink-main)]">
              {NAV_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="hover:text-[var(--accent-camel)] transition-colors">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <div className="text-[10px] tracking-[0.22em] text-[var(--ink-muted)] uppercase">
              Contact &amp; Social
            </div>
            <ul className="space-y-2.5 text-xs text-[var(--ink-main)]">
              <li>
                <a
                  href={BRAND.lineAtUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[32px] items-center gap-2.5 hover:text-[#06C755] transition-colors"
                >
                  <IconLine className="h-4 w-4 shrink-0 text-[#06C755]" />
                  <span>官方 LINE@：{BRAND.lineAtId}</span>
                </a>
              </li>
              <li>
                <a
                  href={BRAND.instagramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[32px] items-center gap-2.5 hover:text-[#C13584] transition-colors"
                >
                  <IconInstagram className="h-4 w-4 shrink-0 text-[#C13584]" />
                  <span>Instagram：{BRAND.instagramHandle}</span>
                </a>
              </li>
              <li>
                <a
                  href={BRAND.threadsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[32px] items-center gap-2.5 hover:text-[var(--accent-camel)] transition-colors"
                >
                  <IconThreads className="h-4 w-4 shrink-0 text-[var(--ink-main)]" />
                  <span>Threads：{BRAND.instagramHandle}</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-[var(--line-soft)] pt-6 text-[11px] text-[var(--ink-muted)] sm:flex-row sm:items-center sm:justify-between">
          <div>© 2026 {BRAND.nameZh} {BRAND.nameEn}. All rights reserved.</div>
          <div>{BRAND.invoiceNote}</div>
        </div>
      </div>
    </footer>
  );
}
