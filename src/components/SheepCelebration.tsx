"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useCart } from "@/components/CartProvider";

interface ParticleSpec {
  id: number;
  isCoin: boolean;
  size: number;
  color: string;
  dx: number;
  up: number;
  dur: number;
}

const RIBBON_COLORS = ["#e0484a", "#ff8f6b", "#4fc3d0"];

// 24 顆固定分布＋微隨機感的金幣與彩帶（純 CSS 動畫，iPhone Safari / LINE 瀏覽器 100% 順暢播放）
const PARTICLES: ParticleSpec[] = Array.from({ length: 24 }, (_, i) => {
  const spread = ((i / 23) - 0.5) * 210 + ((i % 3) - 1) * 14;
  const up = 85 + ((i * 37) % 85);
  const dur = 1.35 + ((i * 19) % 55) / 100;
  const size = 7 + (i % 5);
  return {
    id: i,
    isCoin: i % 2 === 0,
    size,
    color: RIBBON_COLORS[i % 3],
    dx: Math.round(spread),
    up,
    dur,
  };
});

export function SheepCelebration() {
  const { sheepTriggerId } = useCart();
  const [visibleKey, setVisibleKey] = useState(0);

  // 預先載入小羊圖片，確保手機點擊結帳瞬間 0 延遲
  useEffect(() => {
    const preload = new window.Image();
    preload.src = "/images/sheep-ingot.webp";
  }, []);

  useEffect(() => {
    if (sheepTriggerId === 0) return;
    const startTimer = window.setTimeout(() => {
      setVisibleKey(sheepTriggerId);
    }, 150);
    return () => window.clearTimeout(startTimer);
  }, [sheepTriggerId]);

  useEffect(() => {
    if (visibleKey === 0) return;
    const endTimer = window.setTimeout(() => {
      setVisibleKey((cur) => (cur === visibleKey ? 0 : cur));
    }, 4600);
    return () => window.clearTimeout(endTimer);
  }, [visibleKey]);

  if (visibleKey === 0) return null;

  return (
    <div
      key={visibleKey}
      role="status"
      aria-live="polite"
      className="no-print sheep-fx-wrap"
    >
      <div className="sheep-fx">
        <div className="sheep-fx-stage">
          <div className="sheep-fx-glow" />
          <div className="sheep-fx-say">恭喜發財！</div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/sheep-ingot.webp"
            alt="抱著金元寶的小羊"
            className="sheep-fx-img"
          />
          <p className="sheep-fx-thx">
            感謝購買
            <br />
            請繼續填寫取貨資料
          </p>
        </div>

        {/* 24 顆純 CSS 金幣與彩帶 */}
        {PARTICLES.map((p) => {
          const style: CSSProperties & Record<string, string> = {
            width: `${p.size}px`,
            height: `${p.isCoin ? p.size : p.size * 0.55}px`,
            borderRadius: p.isCoin ? "50%" : "1px",
            background: p.isCoin ? "#f2cf55" : p.color,
            border: p.isCoin ? "1.5px solid #130f0e" : "none",
            boxSizing: "border-box",
            "--dx": `${p.dx}px`,
            "--up": `${p.up}px`,
            "--dur": `${p.dur}s`,
          };
          return <span key={p.id} className="sheep-fx-particle" style={style} />;
        })}
      </div>
    </div>
  );
}
