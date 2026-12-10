"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Direction } from "@/content/siteDefaults";
import {
  resolveDomainVisual,
  type DomainVisualKind,
} from "@/lib/viewTransitions";

type OpticalChannel = "bench" | DomainVisualKind;

const researchLabels: Partial<Record<string, string>> = {
  数据工程: "Data Reliability",
  "AI 评测": "AI Evaluation",
  "Agent 系统": "Agent Harness",
};

const CHANNEL_HUD: Record<
  OpticalChannel,
  { title: string; spec: string }
> = {
  bench: {
    title: "OPTICAL BENCH · 264° OKLCH",
    spec: "VERNIER 0.01MM",
  },
  lineage: {
    title: "CH.01 // STRATA LINEAGE",
    spec: "λ 478NM · LOCKED",
  },
  eval: {
    title: "CH.02 // DIFFRACTION MATRIX",
    spec: "λ 512NM · BALANCED",
  },
  harness: {
    title: "CH.03 // STATE ESCAPEMENT",
    spec: "λ 442NM · GOVERNED",
  },
};

function formatVernierCoord(axis: string, value: number): string {
  const mm = value * 12.5;
  const sign = mm >= 0 ? "+" : "-";
  return `${axis}${sign}${Math.abs(mm).toFixed(1).padStart(4, "0")}`;
}

export function HeroOpticalStage({
  directions,
}: {
  directions: readonly Direction[];
}) {
  const [hovered, setHovered] = useState<DomainVisualKind | null>(null);
  const [pinned, setPinned] = useState<DomainVisualKind | null>(null);
  // 仅在首次交互某个研究方向后再挂载对应通道底板，避免首屏同时并发下载 3 张不可见通道图抢占带宽
  const [mountedChannels, setMountedChannels] = useState<
    ReadonlyArray<DomainVisualKind>
  >([]);
  const stageRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const frameRef = useRef(0);
  const pointerInsideRef = useRef(false);
  const pointerPosRef = useRef({ x: 0, y: 0 });

  const activeChannel: OpticalChannel = hovered ?? pinned ?? "bench";
  const hud = CHANNEL_HUD[activeChannel];
  const specRef = useRef(hud.spec);

  const ensureChannelMounted = (domain: DomainVisualKind) => {
    setMountedChannels((current) =>
      current.includes(domain) ? current : [...current, domain],
    );
  };

  useEffect(
    () => () => {
      if (frameRef.current !== 0) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
      }
    },
    [],
  );

  // 当指针不在舞台内时，由本组件自身同步当前通道规格铭牌，避免跨组件 DOM 耦合
  useEffect(() => {
    specRef.current = hud.spec;
    if (!pointerInsideRef.current && readoutRef.current) {
      readoutRef.current.textContent = hud.spec;
    }
  }, [hud.spec]);

  const scheduleVernierReadout = () => {
    if (frameRef.current !== 0) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const stage = stageRef.current;
      const readout = readoutRef.current;
      if (!stage || !readout) return;

      if (!pointerInsideRef.current) {
        readout.textContent = specRef.current;
        return;
      }

      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const { x, y } = pointerPosRef.current;
      const nx = Math.max(-1, Math.min(1, ((x - rect.left) / rect.width - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, ((y - rect.top) / rect.height - 0.5) * 2));
      readout.textContent = `${formatVernierCoord("X", nx)} · ${formatVernierCoord("Y", -ny)}`;
    });
  };

  const handleStagePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    pointerInsideRef.current = true;
    pointerPosRef.current = { x: event.clientX, y: event.clientY };
    scheduleVernierReadout();
  };

  const handleStagePointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    pointerInsideRef.current = false;
    if (frameRef.current !== 0) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
    const nextSpec = CHANNEL_HUD[pinned ?? "bench"].spec;
    specRef.current = nextSpec;
    if (readoutRef.current) {
      readoutRef.current.textContent = nextSpec;
    }
    setHovered(null);
  };

  return (
    <div
      ref={stageRef}
      className="hero-optical-stage spotlight-card"
      data-channel={activeChannel}
      onPointerMove={handleStagePointerMove}
      onPointerLeave={handleStagePointerLeave}
    >
      <div className="hero-optical-hud" aria-hidden="true">
        <span className="hero-optical-hud-dot">{hud.title}</span>
        <span ref={readoutRef} data-vernier-readout>
          {hud.spec}
        </span>
      </div>

      <div className="hero-optical-viewport" aria-hidden="true">
        <div
          className="hero-optical-plate"
          data-active={activeChannel === "bench"}
        />
        {mountedChannels.map((domain) => (
          <div
            key={domain}
            className="hero-optical-channel-plate domain-visual-plate"
            data-domain={domain}
            data-active={activeChannel === domain}
          />
        ))}
        <div className="hero-optical-reticle" />
      </div>

      <ol className="home-directions" aria-label="当前研究方向">
        {directions.map(({ label }, index) => {
          const domain = resolveDomainVisual(label, index);
          const isActive = activeChannel === domain;
          const isPinned = pinned === domain;
          return (
            <li key={label}>
              <button
                type="button"
                className="home-direction-btn"
                aria-pressed={isPinned}
                data-active={isActive || undefined}
                data-pinned={isPinned || undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") {
                    ensureChannelMounted(domain);
                    setHovered(domain);
                  }
                }}
                onClick={() => {
                  ensureChannelMounted(domain);
                  setPinned((current) => {
                    const next = current === domain ? null : domain;
                    if (next === null) setHovered(null);
                    return next;
                  });
                }}
              >
                <span aria-hidden="true">
                  {String(index + 1).padStart(2, "0")} /
                </span>
                <span>{researchLabels[label] ?? label}</span>
                <i aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
