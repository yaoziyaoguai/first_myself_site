"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { updateArchiveQuery } from "@/lib/archiveNavigation";

export function ArticleSearch() {
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";
  // 维护本地草稿态与自发提交队列：本组件自身连续输入触发的异步 URL 回显不回写覆盖 draft，
  // 仅外部筛选变更（如点击「清除筛选」或浏览器前进/后退）才重置输入框文本。
  const [draft, setDraft] = useState(urlQuery);
  const [syncedUrlQuery, setSyncedUrlQuery] = useState(urlQuery);
  const [committedQueue, setCommittedQueue] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const isComposingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  if (urlQuery !== syncedUrlQuery) {
    setSyncedUrlQuery(urlQuery);
    const matchIndex = committedQueue.indexOf(urlQuery);
    if (matchIndex !== -1) {
      setCommittedQueue(committedQueue.slice(matchIndex + 1));
    } else {
      setCommittedQueue([]);
      setDraft(urlQuery);
    }
  }

  useEffect(() => {
    const scrollY = history.state?.articleArchiveScrollY;
    if (typeof scrollY !== "number") return;
    const frame = requestAnimationFrame(() =>
      window.scrollTo({ top: scrollY, behavior: "instant" }),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  const commitQuery = (value: string) => {
    setCommittedQueue((queue) => [...queue.slice(-15), value]);
    updateArchiveQuery((params) => {
      params.delete("page");
      if (value) params.set("q", value);
      else params.delete("q");
    });
  };

  const clearQuery = () => {
    setDraft("");
    commitQuery("");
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
        value={draft}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(event) => {
          isComposingRef.current = false;
          const value = event.currentTarget.value;
          setDraft(value);
          commitQuery(value);
        }}
        onKeyDown={(event) => {
          if (
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          ) {
            return;
          }
          if (event.key === "Escape") {
            if (draft) {
              event.preventDefault();
              clearQuery();
            } else {
              event.currentTarget.blur();
            }
          }
        }}
        onChange={(event) => {
          const value = event.target.value;
          setDraft(value);
          if (!isComposingRef.current) {
            commitQuery(value);
          }
        }}
      />
      {draft ? (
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
