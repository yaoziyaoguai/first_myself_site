"use client";

import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";

const PROXIMITY_RADIUS_PX = 140;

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
        for (const card of cards) {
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

      // 阶段 1：集中读取所有卡片与光学主舞台几何边界，避免读写交错触发强制回流。
      const cardMeasurements: { card: HTMLElement; bounds: DOMRect }[] = [];
      for (const card of cards) {
        cardMeasurements.push({ card, bounds: card.getBoundingClientRect() });
      }
      const stageRect = stage ? stage.getBoundingClientRect() : null;

      // 阶段 2：集中写入 CSS 自定义属性，跳过已归零的远距卡片写入。
      for (const { card, bounds } of cardMeasurements) {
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
        const nx = Math.max(
          -1,
          Math.min(1, ((x - stageRect.left) / stageRect.width - 0.5) * 2),
        );
        const ny = Math.max(
          -1,
          Math.min(1, ((y - stageRect.top) / stageRect.height - 0.5) * 2),
        );
        stage.style.setProperty("--stage-px", nx.toFixed(3));
        stage.style.setProperty("--stage-py", ny.toFixed(3));
      }
    });
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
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
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      {children}
    </div>
  );
}
