"use client";

import { useEffect, useRef, useState } from "react";
import { useCart } from "@/components/CartProvider";

export function SheepCelebration() {
  const { sheepTriggerId } = useCart();
  const [visibleKey, setVisibleKey] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (sheepTriggerId === 0) return;
    setVisibleKey(sheepTriggerId);
  }, [sheepTriggerId]);

  useEffect(() => {
    if (visibleKey === 0) return;
    const fx = containerRef.current;
    if (!fx) return;

    fx.querySelectorAll(".sheep-fx-particle").forEach((el) => el.remove());

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!prefersReduced) {
      const colors = ["#e0484a", "#ff8f6b", "#4fc3d0"];
      for (let i = 0; i < 24; i++) {
        const p = document.createElement("i");
        const isCoin = i % 2 === 0;
        const size = 6 + Math.random() * 5;
        p.className = "sheep-fx-particle";
        p.style.left = "101px";
        p.style.top = "162px";
        p.style.width = `${size}px`;
        p.style.height = `${isCoin ? size : size * 0.5}px`;
        if (isCoin) {
          p.style.borderRadius = "50%";
          p.style.background = "#f2cf55";
          p.style.border = "1.5px solid #130f0e";
          p.style.boxSizing = "border-box";
        } else {
          p.style.background = colors[i % 3];
        }
        fx.appendChild(p);

        const dx = (Math.random() - 0.5) * 190;
        const up = 70 + Math.random() * 80;
        p.animate(
          [
            { transform: "translate(0, 0)", easing: "ease-out" },
            {
              transform: `translate(${dx * 0.7}px, ${-up}px) rotate(360deg)`,
              offset: 0.45,
              easing: "ease-in",
            },
            { transform: `translate(${dx}px, 50px) rotate(720deg)` },
          ],
          1400 + Math.random() * 500
        ).onfinish = () => p.remove();
      }
    }

    const timer = window.setTimeout(() => {
      setVisibleKey((cur) => (cur === visibleKey ? 0 : cur));
    }, 4600);

    return () => window.clearTimeout(timer);
  }, [visibleKey]);

  if (visibleKey === 0) return null;

  return (
    <div
      key={visibleKey}
      ref={containerRef}
      role="status"
      aria-live="polite"
      className="no-print sheep-fx"
    >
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
  );
}
