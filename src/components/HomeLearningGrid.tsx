"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function HomeLearningGrid({ children }: { children: ReactNode }) {
  const grid = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNearby(true);
        observer.disconnect();
      }
    }, { rootMargin: "600px 0px" });
    observer.observe(grid.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="home-learning-grid" ref={grid} data-defer-images={!nearby || undefined}>
      {children}
    </div>
  );
}
