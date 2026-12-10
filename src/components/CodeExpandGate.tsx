"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState, type MouseEvent } from "react";

export function CodeExpandGate({ totalLines }: { totalLines: number }) {
  const [expanded, setExpanded] = useState(false);

  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    const next = !expanded;
    setExpanded(next);
    const block = event.currentTarget.closest<HTMLElement>(".article-code");
    if (block) {
      if (next) block.removeAttribute("data-collapsed");
      else {
        block.setAttribute("data-collapsed", "true");
        block.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
      }
    }
  };

  return (
    <div className="article-code-gate">
      <button
        type="button"
        className="article-code-gate-button"
        aria-expanded={expanded}
        onClick={toggle}
      >
        {expanded ? (
          <>
            <ChevronUp size={14} aria-hidden="true" />
            <span>收起长代码</span>
          </>
        ) : (
          <>
            <ChevronDown size={14} aria-hidden="true" />
            <span>展开全部 {totalLines} 行代码</span>
          </>
        )}
      </button>
    </div>
  );
}
