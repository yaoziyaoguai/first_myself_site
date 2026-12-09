"use client";

import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";

export function SpotlightSurfaces({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  const frameRef = useRef(0);
  const activeCardRef = useRef<HTMLElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });

  useEffect(
    () => () => {
      if (frameRef.current !== 0) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
      activeCardRef.current = null;
    },
    [],
  );

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    const card = (event.target as Element).closest<HTMLElement>(
      ".spotlight-card",
    );
    if (!card) return;
    activeCardRef.current = card;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    if (frameRef.current !== 0) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const target = activeCardRef.current;
      if (!target) return;
      const bounds = target.getBoundingClientRect();
      target.style.setProperty(
        "--spot-x",
        `${pointerRef.current.x - bounds.left}px`,
      );
      target.style.setProperty(
        "--spot-y",
        `${pointerRef.current.y - bounds.top}px`,
      );
    });
  };

  return (
    <div className={className} onPointerMove={onPointerMove}>
      {children}
    </div>
  );
}
