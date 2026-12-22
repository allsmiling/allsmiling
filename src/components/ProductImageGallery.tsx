"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { IconClose } from "@/components/Icons";

interface ProductImageGalleryProps {
  images: string[];
  title: string;
}

export function ProductImageGallery({ images, title }: ProductImageGalleryProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const safeIndex = images.length > 0 ? Math.min(activeIndex, images.length - 1) : 0;
  const activeUrl = images[safeIndex] ?? null;

  useEffect(() => {
    if (!lightboxOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setLightboxOpen(false);
      if (images.length > 1 && e.key === "ArrowLeft") {
        setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
      }
      if (images.length > 1 && e.key === "ArrowRight") {
        setActiveIndex((prev) => (prev + 1) % images.length);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, images.length]);

  if (!activeUrl) {
    return (
      <div className="flex aspect-square items-center justify-center border border-[var(--line-soft)] bg-[var(--bg-band)]/60 p-8 text-center text-xs text-[var(--ink-muted)]">
        尚無商品實拍圖
      </div>
    );
  }

  function showPrev() {
    setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
  }

  function showNext() {
    setActiveIndex((prev) => (prev + 1) % images.length);
  }

  return (
    <div className="space-y-3">
      {/* 主圖預覽（點擊可放大看細節，多圖支援左右切換） */}
      <div className="group relative aspect-square w-full overflow-hidden border border-[var(--line-soft)] bg-[var(--bg-band)]/50">
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label="放大檢視商品細節圖"
          className="relative block h-full w-full cursor-zoom-in"
        >
          <Image
            src={activeUrl}
            alt={`${title} 圖片 ${safeIndex + 1}`}
            fill
            sizes="(max-width: 768px) 100vw, 50vw"
            className="object-cover"
            priority={safeIndex === 0}
          />
        </button>

        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={showPrev}
              aria-label="上一張圖片"
              className="absolute left-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--line-soft)] bg-[var(--bg-canvas)]/90 text-[var(--ink-main)] shadow-sm transition hover:bg-[var(--bg-canvas)] cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              onClick={showNext}
              aria-label="下一張圖片"
              className="absolute right-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--line-soft)] bg-[var(--bg-canvas)]/90 text-[var(--ink-main)] shadow-sm transition hover:bg-[var(--bg-canvas)] cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </>
        )}

        <div className="pointer-events-none absolute bottom-2.5 right-2.5 border border-[var(--line-soft)] bg-[var(--bg-canvas)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--ink-main)]">
          {safeIndex + 1} / {images.length}・點圖放大
        </div>
      </div>

      {/* 下方縮圖列（點任一張立刻切換上方大圖） */}
      {images.length > 1 && (
        <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-5">
          {images.map((imgUrl, idx) => {
            const isActive = idx === safeIndex;
            return (
              <button
                key={`${imgUrl}-${idx}`}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`切換至第 ${idx + 1} 張圖片`}
                aria-pressed={isActive}
                className={`relative aspect-square overflow-hidden border bg-[var(--bg-band)]/50 transition cursor-pointer ${
                  isActive
                    ? "border-[var(--ink-main)] ring-2 ring-[var(--ink-main)]"
                    : "border-[var(--line-soft)] opacity-75 hover:opacity-100 hover:border-[var(--ink-main)]"
                }`}
              >
                <Image
                  src={imgUrl}
                  alt={`${title} 縮圖 ${idx + 1}`}
                  fill
                  sizes="(max-width: 768px) 25vw, 120px"
                  className="object-cover"
                />
              </button>
            );
          })}
        </div>
      )}

      {/* 全螢幕放大細節燈箱 */}
      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="關閉放大檢視"
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-black/50 text-white hover:bg-black/80 cursor-pointer"
          >
            <IconClose className="h-5 w-5" />
          </button>

          <div className="relative h-[78dvh] w-full max-w-4xl">
            <Image
              src={activeUrl}
              alt={`${title} 放大細節 ${safeIndex + 1}`}
              fill
              sizes="100vw"
              className="object-contain"
            />
          </div>

          {images.length > 1 && (
            <div className="mt-4 flex items-center gap-4 text-xs text-white">
              <button
                type="button"
                onClick={showPrev}
                className="min-h-[40px] rounded-full border border-white/35 bg-white/10 px-4 py-1.5 hover:bg-white/25 cursor-pointer"
              >
                上一張
              </button>
              <span>
                {safeIndex + 1} / {images.length}
              </span>
              <button
                type="button"
                onClick={showNext}
                className="min-h-[40px] rounded-full border border-white/35 bg-white/10 px-4 py-1.5 hover:bg-white/25 cursor-pointer"
              >
                下一張
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
