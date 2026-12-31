import { isPreviewModeActive } from "@/lib/preview";

export async function PreviewBanner() {
  const active = await isPreviewModeActive();
  if (!active) return null;

  return (
    <div className="no-print border-b-2 border-[var(--ink-main)] bg-[var(--accent-butter)] px-4 py-2 text-center text-xs font-bold text-[var(--ink-main)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <span>
          內部預覽測試模式中｜可檢視並測試下單「草稿」商品（一般客人完全看不到）
        </span>
        <a
          href="/api/preview?exit=1"
          className="inline-block border border-[var(--ink-main)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-[11px] hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)] transition"
        >
          離開預覽模式
        </a>
      </div>
    </div>
  );
}
