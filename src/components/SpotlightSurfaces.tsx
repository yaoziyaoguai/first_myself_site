"use client";

import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";

const PROXIMITY_RADIUS_PX = 140;

function formatVernierCoord(axis: string, value: number): string {
  const mm = value * 12.5;
  const sign = mm >= 0 ? "+" : "-";
  return `${axis}${sign}${Math.abs(mm).toFixed(1).padStart(4, "0")}`;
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
      const cards = Array.from(
        root.querySelectorAll<HTMLElement>(".spotlight-card"),
      );
      const stage = root.querySelector<HTMLElement>(".hero-optical-stage");
      const readout = stage?.querySelector<HTMLElement>(
        "[data-vernier-readout]",
      );

      // Phase 1: 集中批量读取所有几何布局，避免读-写交替触发强制同步回流（Layout Thrashing）
      const cardRects = active
        ? cards.map((card) => ({ card, bounds: card.getBoundingClientRect() }))
        : [];
      const stageRect = active && stage ? stage.getBoundingClientRect() : null;

      // Phase 2: 集中批量写入 CSS 自定义属性与 HUD 游标读数
      if (!active) {
        for (const card of cards) {
          card.style.setProperty("--spot-opacity", "0");
        }
        if (stage) {
          stage.style.setProperty("--stage-px", "0");
          stage.style.setProperty("--stage-py", "0");
          if (readout?.dataset.defaultSpec) {
            readout.textContent = readout.dataset.defaultSpec;
          }
        }
        return;
      }

      for (const { card, bounds } of cardRects) {
        const dx = Math.max(bounds.left - x, 0, x - bounds.right);
        const dy = Math.max(bounds.top - y, 0, y - bounds.bottom);
        const distance = Math.hypot(dx, dy);

        if (distance > PROXIMITY_RADIUS_PX) {
          card.style.setProperty("--spot-opacity", "0");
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

        if (readout) {
          const insideStage =
            x >= stageRect.left &&
            x <= stageRect.right &&
            y >= stageRect.top &&
            y <= stageRect.bottom;
          if (insideStage) {
            readout.textContent = `${formatVernierCoord("X", nx)} · ${formatVernierCoord("Y", -ny)}`;
          } else if (readout.dataset.defaultSpec) {
            readout.textContent = readout.dataset.defaultSpec;
          }
        }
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
