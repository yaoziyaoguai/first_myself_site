"use client";

import { useState } from "react";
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

export function HeroOpticalStage({
  directions,
}: {
  directions: readonly Direction[];
}) {
  const [hovered, setHovered] = useState<DomainVisualKind | null>(null);
  const [pinned, setPinned] = useState<DomainVisualKind | null>(null);

  const activeChannel: OpticalChannel = hovered ?? pinned ?? "bench";
  const hud = CHANNEL_HUD[activeChannel];

  return (
    <div
      className="hero-optical-stage spotlight-card"
      data-channel={activeChannel}
      onPointerLeave={() => setHovered(null)}
    >
      <div className="hero-optical-hud" aria-hidden="true">
        <span className="hero-optical-hud-dot">{hud.title}</span>
        <span data-vernier-readout data-default-spec={hud.spec}>
          {hud.spec}
        </span>
      </div>

      <div className="hero-optical-viewport" aria-hidden="true">
        <div
          className="hero-optical-plate"
          data-active={activeChannel === "bench"}
        />
        {(["lineage", "eval", "harness"] as const).map((domain) => (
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
            <li
              key={label}
              data-active={isActive || undefined}
              data-pinned={isPinned || undefined}
              onPointerEnter={() => setHovered(domain)}
              onClick={() =>
                setPinned((current) => (current === domain ? null : domain))
              }
            >
              <span aria-hidden="true">
                {String(index + 1).padStart(2, "0")} /
              </span>
              <span>{researchLabels[label] ?? label}</span>
              <i aria-hidden="true" />
            </li>
          );
        })}
      </ol>
    </div>
  );
}
