const activeTimers = new WeakMap<HTMLElement, number>();

/**
 * 为目录或 AI 引用定位到的章节标题触发一次克制的钴蓝游标锚定闪烁，
 * 让读者视线在平滑滚动到达瞬间立即锁定目标段落。
 */
export function flashHeadingTarget(target: HTMLElement | null): void {
  if (!target || typeof window === "undefined") return;
  const previous = activeTimers.get(target);
  if (previous !== undefined) {
    window.clearTimeout(previous);
  }

  const element = target.closest<HTMLElement>(".article-heading") ?? target;
  delete element.dataset.headingFlash;
  void element.offsetWidth;
  element.dataset.headingFlash = "true";

  const timer = window.setTimeout(() => {
    delete element.dataset.headingFlash;
    activeTimers.delete(target);
  }, 1_300);
  activeTimers.set(target, timer);
}
