import type { Metadata } from "next";
import { Suspense } from "react";
import { Noto_Sans_TC, Noto_Serif_TC } from "next/font/google";
import "./globals.css";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartProvider } from "@/components/CartProvider";
import { CartDrawer } from "@/components/CartDrawer";
import { BRAND } from "@/lib/constants";

const notoSansTC = Noto_Sans_TC({
  variable: "--font-sans-tc",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  display: "swap",
});

const notoSerifTC = Noto_Serif_TC({
  variable: "--font-serif-tc",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `${BRAND.nameZh} ${BRAND.nameEn}｜原創插畫・手繪春聯・手作布藝`,
    template: `%s｜${BRAND.nameZh} ${BRAND.nameEn}`,
  },
  description: BRAND.tagline,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-Hant"
      className={`${notoSansTC.variable} ${notoSerifTC.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-main)] selection:bg-[var(--accent-butter)] selection:text-[var(--ink-main)]">
        <CartProvider>
          <Suspense fallback={<div className="h-16 border-b border-[var(--line-soft)] bg-[var(--bg-canvas)]" />}>
            <SiteHeader />
          </Suspense>
          <main className="flex-1">{children}</main>
          <Suspense fallback={null}>
            <SiteFooter />
          </Suspense>
          <CartDrawer />
        </CartProvider>
      </body>
    </html>
  );
}
