"use client";

import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";

const PROXIMITY_RADIUS_PX = 140;

function prefersReducedMotion(): boolean {
  return Boolean(
    typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
}

export function SpotlightSurfaces({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef(0);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  useEffect(
    () => () => {
      if (frameRef.current !== 0) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
    },
    [],
  );

  const scheduleUpdate = () => {
    if (frameRef.current !== 0) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const root = containerRef.current;
      if (!root) return;

      const { x, y, active } = pointerRef.current;
      const cards = root.querySelectorAll<HTMLElement>(".spotlight-card");
      const stage = root.querySelector<HTMLElement>(".hero-optical-stage");

      if (!active) {
        for (let i = 0; i < cards.length; i++) {
          const card = cards[i]!;
          if (card.style.getPropertyValue("--spot-opacity") !== "0") {
            card.style.setProperty("--spot-opacity", "0");
          }
        }
        if (stage) {
          stage.style.setProperty("--stage-px", "0");
          stage.style.setProperty("--stage-py", "0");
        }
        return;
      }

      // Phase 1: 集中批量读取所有几何布局（严格在任何 style 写入之前完成）
      const cardBounds: DOMRect[] = new Array(cards.length);
      for (let i = 0; i < cards.length; i++) {
        cardBounds[i] = cards[i]!.getBoundingClientRect();
      }
      const stageRect = stage ? stage.getBoundingClientRect() : null;

      // Phase 2: 集中批量写入 CSS 自定义属性；跳过隐藏 Tab 中的零尺寸卡片及已归零远距卡片
      for (let i = 0; i < cards.length; i++) {
        const card = cards[i]!;
        const bounds = cardBounds[i]!;
        if (bounds.width <= 0 && bounds.height <= 0) continue;

        const dx = Math.max(bounds.left - x, 0, x - bounds.right);
        const dy = Math.max(bounds.top - y, 0, y - bounds.bottom);
        const distance = Math.hypot(dx, dy);

        if (distance > PROXIMITY_RADIUS_PX) {
          if (card.style.getPropertyValue("--spot-opacity") !== "0") {
            card.style.setProperty("--spot-opacity", "0");
          }
          continue;
        }

        const intensity =
          distance === 0
            ? 1
            : Number((1 - distance / PROXIMITY_RADIUS_PX).toFixed(3));
        card.style.setProperty("--spot-x", `${Math.round(x - bounds.left)}px`);
        card.style.setProperty("--spot-y", `${Math.round(y - bounds.top)}px`);
        card.style.setProperty("--spot-opacity", String(intensity));
      }

      if (stage && stageRect && stageRect.width > 0 && stageRect.height > 0) {
        const rawX = ((x - stageRect.left) / stageRect.width - 0.5) * 2;
        const rawY = ((y - stageRect.top) / stageRect.height - 0.5) * 2;
        const nx = Math.max(-1, Math.min(1, rawX));
        const ny = Math.max(-1, Math.min(1, rawY));
        stage.style.setProperty("--stage-px", nx.toFixed(3));
        stage.style.setProperty("--stage-py", ny.toFixed(3));
      }
    });
  };

  // 使用捕获阶段注册 rAF，保证本组件的纯 CSS 变量读写优先于子组件 HeroOpticalStage 的文本 DOM 更新，
  // 杜绝同帧内「写 textContent -> 读 getBoundingClientRect()」的跨组件强制同步回流。
  const onPointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || prefersReducedMotion()) return;
    pointerRef.current = {
      x: event.clientX,
      y: event.clientY,
      active: true,
    };
    scheduleUpdate();
  };

  const onPointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    pointerRef.current.active = false;
    scheduleUpdate();
  };

  return (
    <div
      ref={containerRef}
      className={className}
      onPointerMoveCapture={onPointerMoveCapture}
      onPointerLeave={onPointerLeave}
    >
      {children}
    </div>
  );
}
