export function SmilingLoader({
  label = "正在擺放工作室作品",
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center text-center ${
        compact ? "py-10" : "py-16"
      }`}
    >
      {/* 兜笑了手繪微笑太陽小公仔（純細線 SVG、零 Emoji） */}
      <div className="relative flex flex-col items-center">
        <svg
          viewBox="0 0 64 64"
          className="h-14 w-14 animate-smiling-hop"
          fill="none"
          aria-hidden="true"
        >
          {/* 外圈微光線 */}
          <path
            d="M32 4v5M32 55v5M4 32h5M55 32h5M12.2 12.2l3.5 3.5M48.3 48.3l3.5 3.5M51.8 12.2l-3.5 3.5M15.7 48.3l-3.5 3.5"
            stroke="#B8966E"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.7"
          />
          {/* 奶油兜笑黃臉龐 */}
          <circle
            cx="32"
            cy="32"
            r="18"
            fill="#F8D847"
            stroke="#2F251D"
            strokeWidth="1.75"
          />
          {/* 紅潤雙頰 */}
          <circle cx="22.5" cy="34.5" r="3" fill="#D96B66" opacity="0.75" />
          <circle cx="41.5" cy="34.5" r="3" fill="#D96B66" opacity="0.75" />
          {/* 眨眼小豆眼 */}
          <g className="animate-smiling-blink">
            <circle cx="25.5" cy="29.5" r="1.8" fill="#2F251D" />
            <circle cx="38.5" cy="29.5" r="1.8" fill="#2F251D" />
          </g>
          {/* 溫柔微笑弧線 */}
          <path
            d="M27.5 35.5c1.3 2.2 3.1 3.1 4.5 3.1s3.2-.9 4.5-3.1"
            stroke="#2F251D"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>

        {/* 底部彈跳呼吸小影子 */}
        <div className="mt-1 h-1.5 w-9 rounded-full bg-[var(--ink-main)] animate-smiling-shadow" />
      </div>

      {/* 溫暖提示字＋律動三小點 */}
      <div className="mt-4 inline-flex items-center gap-1 text-xs tracking-[0.14em] text-[var(--ink-muted)]">
        <span>{label}</span>
        <span className="inline-flex items-center gap-0.5 pl-0.5" aria-hidden="true">
          <span className="h-1 w-1 rounded-full bg-[var(--accent-camel)] animate-smiling-dot-1" />
          <span className="h-1 w-1 rounded-full bg-[var(--accent-camel)] animate-smiling-dot-2" />
          <span className="h-1 w-1 rounded-full bg-[var(--accent-camel)] animate-smiling-dot-3" />
        </span>
      </div>
    </div>
  );
}
