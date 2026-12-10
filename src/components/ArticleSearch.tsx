"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { updateArchiveQuery } from "@/lib/archiveNavigation";
import { runSoftViewTransition } from "@/lib/viewTransitions";

export function ArticleSearch() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const scrollY = history.state?.articleArchiveScrollY;
    if (typeof scrollY !== "number") return;
    const frame = requestAnimationFrame(() =>
      window.scrollTo({ top: scrollY, behavior: "instant" }),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  const clearQuery = () => {
    runSoftViewTransition(() => {
      updateArchiveQuery((params) => {
        params.delete("page");
        params.delete("q");
      });
    });
    inputRef.current?.focus();
  };

  return (
    <div className="archive-search">
      <Search size={16} aria-hidden="true" />
      <input
        ref={inputRef}
        aria-label="搜索文章"
        id="article-search"
        type="search"
        placeholder="筛选标题、摘要或技术栈…"
        value={query}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            if (query) {
              event.preventDefault();
              clearQuery();
            } else {
              event.currentTarget.blur();
            }
          }
        }}
        onChange={(event) => {
          const value = event.target.value;
          updateArchiveQuery((params) => {
            params.delete("page");
            if (value) params.set("q", value);
            else params.delete("q");
          });
        }}
      />
      {query ? (
        <button
          type="button"
          className="archive-search-clear"
          aria-label="清空搜索关键词"
          onClick={clearQuery}
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
      <kbd aria-hidden="true">{focused ? "ESC" : "/"}</kbd>
    </div>
  );
}
