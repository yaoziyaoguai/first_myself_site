"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { List } from "lucide-react";
import { flashHeadingWhenVisible } from "@/lib/headingFlash";

type Section = { id: string; title: string; nested: boolean };

/** 从已渲染的正文获取目录和阅读位置。 */
export function ArticleReadingNav({ articleSlug }: { articleSlug: string }) {
  const [sections, setSections] = useState<Section[]>([]);
  const [active, setActive] = useState(0);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const minimap = useRef<HTMLDivElement>(null);
  const laser = useRef<HTMLSpanElement>(null);
  const progressRef = useRef<HTMLProgressElement>(null);
  const percentRef = useRef<HTMLSpanElement>(null);
  const lastPercentRef = useRef(0);
  const currentIndex = Math.min(active, Math.max(0, sections.length - 1));

  useEffect(() => {
    const content = document.getElementById("article-content")!;
    const headings = Array.from(
      content.querySelectorAll<HTMLElement>(":is(h2, h3)[id]"),
    ).filter((heading) => heading.textContent!.trim());
    let frame = 0;
    const shell = content.closest(".site-shell")!;
    const nav = document.querySelector(".site-nav")!;
    let previousY = window.scrollY;
    let dockHidden = false;
    let peakY = previousY;

    function update() {
      frame = 0;
      // Phase 1: 集中批量读取几何信息，严格在任何 DOM/style 写入前完成，避免强制同步回流
      const scrollY = window.scrollY;
      const contentBottom = content.getBoundingClientRect().bottom;
      const navHeight = nav.getBoundingClientRect().height;
      const threshold = navHeight + 64;
      let activeIndex = -1;
      for (let i = headings.length - 1; i >= 0; i -= 1) {
        if (headings[i]!.getBoundingClientRect().top <= threshold) {
          activeIndex = i;
          break;
        }
      }

      const travel = Math.max(1, contentBottom + scrollY - window.innerHeight);
      const exactRatio = Math.min(1, Math.max(0, scrollY / travel));
      const nextPercent = Math.round(100 * exactRatio);

      if (scrollY <= 0 || scrollY >= travel) {
        dockHidden = false;
      } else if (dockHidden) {
        peakY = Math.max(peakY, scrollY);
        dockHidden = peakY - scrollY < 12;
      } else if (scrollY > 160 && scrollY > previousY) {
        dockHidden = true;
        peakY = scrollY;
      }
      previousY = scrollY;

      // Phase 2: 集中写入，进度条与百分比直写 DOM ref，避免每滚 1% 触发整棵目录树重渲染
      laser.current?.style.setProperty(
        "--reading-progress",
        exactRatio.toFixed(4),
      );
      if (progressRef.current) {
        progressRef.current.value = nextPercent;
        progressRef.current.setAttribute("value", String(nextPercent));
      }
      if (percentRef.current && nextPercent !== lastPercentRef.current) {
        percentRef.current.textContent = `READ ${nextPercent}%`;
      }
      lastPercentRef.current = nextPercent;
      shell.toggleAttribute("data-dock-hidden", dockHidden);
      setActive(Math.max(0, activeIndex));
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(() => {
      setSections(
        headings.map((heading) => ({
          id: heading.id,
          title: heading.textContent!.trim(),
          nested: heading.tagName === "H3",
        })),
      );
      update();
    });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(content);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      shell.removeAttribute("data-dock-hidden");
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [articleSlug]);

  useLayoutEffect(() => {
    const map = minimap.current;
    if (!map) return;
    if (percentRef.current) {
      percentRef.current.textContent = `READ ${lastPercentRef.current}%`;
    }
    const link = map.querySelectorAll<HTMLElement>("a")[currentIndex];
    if (!link) return;
    function positionCursor() {
      map!.style.setProperty("--reading-cursor-y", `${link.offsetTop}px`);
      map!.style.setProperty(
        "--reading-cursor-height",
        `${link.offsetHeight}px`,
      );
    }
    positionCursor();

    // 长文章目录超出桌面粘性视口时，将当前激活章节滚回目录可视区
    const viewport = viewportRef.current;
    if (viewport && viewport.scrollHeight > viewport.clientHeight) {
      const linkTop = link.offsetTop;
      const linkBottom = linkTop + link.offsetHeight;
      if (
        linkTop < viewport.scrollTop + 24 ||
        linkBottom > viewport.scrollTop + viewport.clientHeight - 24
      ) {
        const reduced = Boolean(
          window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
        );
        link.scrollIntoView?.({
          block: "nearest",
          behavior: reduced ? "auto" : "smooth",
        });
      }
    }

    const observer = new ResizeObserver(positionCursor);
    observer.observe(map);
    return () => observer.disconnect();
  }, [currentIndex, sections]);

  const links = (
    <ol className="reading-nav-list">
      {sections.map((section, index) => (
        <li
          key={section.id}
          className={section.nested ? "reading-nav-subsection" : undefined}
        >
          <a
            href={`#${encodeURIComponent(section.id)}`}
            aria-current={currentIndex === index ? "location" : undefined}
            onClick={() => {
              setActive(index);
              if (disclosure.current) disclosure.current.open = false;
              const target = document.getElementById(section.id);
              target?.focus({ preventScroll: true });
              flashHeadingWhenVisible(target);
            }}
          >
            {section.title}
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <>
      <progress
        ref={progressRef}
        className="reading-progress"
        max={100}
        value={0}
        aria-label="阅读进度"
      />
      <span
        ref={laser}
        className="reading-progress-laser"
        aria-hidden="true"
      />
      {sections.length >= 3 && (
        <aside className="reading-nav">
          <nav aria-label="本文目录" className="reading-nav-desktop">
            <p className="reading-nav-label">
              本文目录
              <span>
                {String(currentIndex + 1).padStart(2, "0")}/
                {String(sections.length).padStart(2, "0")}
              </span>
            </p>
            <div ref={viewportRef} className="reading-nav-viewport">
              <div className="reading-nav-minimap" ref={minimap}>
                <span className="reading-nav-cursor" aria-hidden="true" />
                {links}
              </div>
            </div>
            <div className="reading-nav-footer">
              <span ref={percentRef}>READ 0%</span>
              <a href="#blog-article-top" className="reading-nav-top">
                回到顶部 ↑
              </a>
            </div>
          </nav>
          <details ref={disclosure} className="reading-nav-mobile">
            <summary>
              <List size={15} aria-hidden="true" />
              <span>
                章节{" "}
                <span>
                  {String(currentIndex + 1).padStart(2, "0")}/
                  {String(sections.length).padStart(2, "0")}
                </span>
              </span>
            </summary>
            <nav aria-label="移动端本文目录">{links}</nav>
          </details>
        </aside>
      )}
    </>
  );
}
