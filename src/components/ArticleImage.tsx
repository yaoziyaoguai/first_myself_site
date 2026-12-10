"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { Maximize2, X } from "lucide-react";

const ZOOM_STEPS = [100, 185, 260] as const;
const WHEEL_ZOOM_DELTA_THRESHOLD = 40;
const WHEEL_ZOOM_COOLDOWN_MS = 180;

export function ArticleImage({
  src,
  alt,
  ...image
}: ComponentPropsWithoutRef<"img">) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const wheelState = useRef({ delta: 0, lastStepAt: 0 });
  const dragState = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });

  const [open, setOpen] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [dragging, setDragging] = useState(false);

  const zoomPercent = ZOOM_STEPS[zoomIndex];
  const zoomed = zoomIndex > 0;
  const label = alt ? `查看大图：${alt}` : "查看大图";

  const toggleZoom = () => {
    setZoomIndex((current) => (current > 0 ? 0 : 1));
  };

  // React 19 默认以 passive 绑定 onWheel，需用原生非 passive 监听拦截 Ctrl/触控板捏合缩放；
  // 累加 deltaY 并设置步进冷却，防止触控板高频小增量事件单次跳过 185% 直冲 260%。
  useEffect(() => {
    if (!open) return;
    const el = viewport.current;
    if (!el) return;
    wheelState.current = { delta: 0, lastStepAt: 0 };
    const handleWheel = (event: globalThis.WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const now = Date.now();
      const tracker = wheelState.current;
      if (now - tracker.lastStepAt < WHEEL_ZOOM_COOLDOWN_MS) return;
      if (
        tracker.delta !== 0 &&
        Math.sign(tracker.delta) !== Math.sign(event.deltaY)
      ) {
        tracker.delta = 0;
      }
      tracker.delta += event.deltaY;
      if (Math.abs(tracker.delta) < WHEEL_ZOOM_DELTA_THRESHOLD) return;
      const direction = tracker.delta < 0 ? 1 : -1;
      tracker.delta = 0;
      tracker.lastStepAt = now;
      setZoomIndex((current) =>
        Math.max(0, Math.min(ZOOM_STEPS.length - 1, current + direction)),
      );
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [open]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // 触摸设备保留原生 pan-x pan-y pinch-zoom 惯性滚动与双指缩放，不抢占指针捕获
    if (
      !zoomed ||
      event.pointerType === "touch" ||
      event.button !== 0 ||
      !viewport.current
    ) {
      return;
    }
    dragState.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: viewport.current.scrollLeft,
      scrollTop: viewport.current.scrollTop,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.active || !viewport.current) return;
    const dx = event.clientX - dragState.current.startX;
    const dy = event.clientY - dragState.current.startY;
    viewport.current.scrollLeft = dragState.current.scrollLeft - dx;
    viewport.current.scrollTop = dragState.current.scrollTop - dy;
  };

  const stopDragging = () => {
    if (!dragState.current.active) return;
    dragState.current.active = false;
    setDragging(false);
  };

  const onDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === dialog.current) {
      dialog.current.close();
    }
  };

  return (
    <>
      <button
        type="button"
        className="article-image-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        ref={trigger}
        onClick={() => {
          dialog.current!.showModal();
          setOpen(true);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- 保留 Markdown 图片的原始尺寸及外部来源。 */}
        <img {...image} src={src} alt={alt ?? ""} />
        <Maximize2 className="article-image-expand" size={18} aria-hidden="true" />
      </button>
      <dialog
        ref={dialog}
        className="article-image-dialog"
        aria-label={label}
        onClick={onDialogClick}
        onClose={() => {
          setOpen(false);
          setZoomIndex(0);
          setDragging(false);
          dragState.current.active = false;
          trigger.current?.focus();
        }}
      >
        <div className="article-image-tools">
          <span className="article-image-caption-bar">
            {alt || "图片预览"}
          </span>
          <div className="article-image-actions">
            <span className="article-image-scale-badge" aria-hidden="true">
              {zoomPercent}%
            </span>
            <button
              className="text-link"
              type="button"
              onClick={toggleZoom}
            >
              {zoomed ? "适合屏幕" : "放大图片"}
            </button>
            <button
              className="article-image-close"
              type="button"
              aria-label="关闭大图"
              onClick={() => dialog.current!.close()}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div
          ref={viewport}
          className="article-image-viewport"
          data-zoomed={zoomed}
          data-dragging={dragging}
          style={
            zoomed
              ? ({
                  "--lightbox-zoom-width": `${zoomPercent}%`,
                } as React.CSSProperties)
              : undefined
          }
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={stopDragging}
          onPointerCancel={stopDragging}
          onDoubleClick={() =>
            setZoomIndex((current) => (current + 1) % ZOOM_STEPS.length)
          }
        >
          {open ? (
            // eslint-disable-next-line @next/next/no-img-element -- 大图使用文章提供的原始图片。
            <img src={src} alt={alt ?? ""} draggable={false} />
          ) : null}
        </div>
      </dialog>
    </>
  );
}
