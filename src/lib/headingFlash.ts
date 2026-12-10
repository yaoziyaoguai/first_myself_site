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
