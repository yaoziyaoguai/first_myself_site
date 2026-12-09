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

      for (const card of cards) {
        if (!active) {
          card.style.setProperty("--spot-opacity", "0");
          continue;
        }
        const bounds = card.getBoundingClientRect();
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

      const stage = root.querySelector<HTMLElement>(".hero-optical-stage");
      if (stage) {
        if (!active) {
          stage.style.setProperty("--stage-px", "0");
          stage.style.setProperty("--stage-py", "0");
        } else {
          const rect = stage.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const nx = Math.max(
              -1,
              Math.min(1, ((x - rect.left) / rect.width - 0.5) * 2),
            );
            const ny = Math.max(
              -1,
              Math.min(1, ((y - rect.top) / rect.height - 0.5) * 2),
            );
            stage.style.setProperty("--stage-px", nx.toFixed(3));
            stage.style.setProperty("--stage-py", ny.toFixed(3));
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
