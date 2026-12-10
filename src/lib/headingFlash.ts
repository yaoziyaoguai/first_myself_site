const activeTimers = new WeakMap<HTMLElement, number>();
const activeFrames = new WeakMap<HTMLElement, number>();

/**
 * 为目录、命令面板或 AI 引用定位到的章节标题触发一次克制的钴蓝游标锚定脉冲：
 * - WeakMap 统一以实际承载动画的 element 为键，杜绝 target 与父容器键错位；
 * - 使用 Web Animations / rAF 代替 `void element.offsetWidth`，零整页强制同步回流；
 * - 尊重 prefers-reduced-motion: reduce。
 */
export function flashHeadingTarget(target: HTMLElement | null): void {
  if (!target || typeof window === "undefined") return;
  const element = target.closest<HTMLElement>(".article-heading") ?? target;

  const previousTimer = activeTimers.get(element);
  if (previousTimer !== undefined) {
    window.clearTimeout(previousTimer);
    activeTimers.delete(element);
  }
  const previousFrame = activeFrames.get(element);
  if (previousFrame !== undefined) {
    window.cancelAnimationFrame(previousFrame);
    activeFrames.delete(element);
  }

  const applyFlash = () => {
    element.dataset.headingFlash = "true";
    const timer = window.setTimeout(() => {
      delete element.dataset.headingFlash;
      activeTimers.delete(element);
    }, 1_300);
    activeTimers.set(element, timer);
  };

  if (element.dataset.headingFlash === "true") {
    delete element.dataset.headingFlash;
    element.getAnimations?.().forEach((anim) => anim.cancel());
    const frame = window.requestAnimationFrame(() => {
      activeFrames.delete(element);
      applyFlash();
    });
    activeFrames.set(element, frame);
    return;
  }

  applyFlash();
}

/**
 * 在平滑滚动到达目标章节后再触发锚定脉冲，避免长文跳转时脉冲在滚动中途提前结束。
 */
export function flashHeadingWhenVisible(
  target: HTMLElement | null,
  reducedMotion?: boolean,
): void {
  if (!target || typeof window === "undefined") return;
  const reduced =
    reducedMotion ??
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  if (reduced || typeof IntersectionObserver === "undefined") {
    flashHeadingTarget(target);
    return;
  }

  let settled = false;
  let fallbackTimer = 0;
  const observer = new IntersectionObserver(
    (entries) => {
      if (settled) return;
      if (entries.some((entry) => entry.isIntersecting)) {
        settled = true;
        window.clearTimeout(fallbackTimer);
        observer.disconnect();
        flashHeadingTarget(target);
      }
    },
    { threshold: 0.2 },
  );
  observer.observe(target);

  fallbackTimer = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    observer.disconnect();
    flashHeadingTarget(target);
  }, 680);
}
