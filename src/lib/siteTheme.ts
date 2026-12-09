export const siteThemeScript = `(()=>{let d=matchMedia("(prefers-color-scheme: dark)").matches;try{const t=localStorage.theme;if(t==="light"||t==="dark")d=t==="dark"}catch(e){if(e.name!=="SecurityError")throw e}document.documentElement.classList.toggle("dark",d)})()`;

export type ThemeToggleOrigin = {
  clientX?: number;
  clientY?: number;
  currentTarget?: EventTarget | null;
};

function resolveApertureCenter(origin?: ThemeToggleOrigin): {
  x: number;
  y: number;
} {
  if (
    origin &&
    typeof origin.clientX === "number" &&
    typeof origin.clientY === "number" &&
    (origin.clientX !== 0 || origin.clientY !== 0)
  ) {
    return { x: origin.clientX, y: origin.clientY };
  }

  const target = origin?.currentTarget;
  if (
    target &&
    typeof (target as HTMLElement).getBoundingClientRect === "function"
  ) {
    const rect = (target as HTMLElement).getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
  }

  const width = typeof window !== "undefined" ? window.innerWidth : 1280;
  return { x: Math.max(24, width - 48), y: 30 };
}

let themeTransitionSeq = 0;

function ignoreSkippedViewTransition(error: unknown) {
  if (
    error instanceof DOMException &&
    (error.name === "AbortError" || error.name === "InvalidStateError")
  ) {
    return;
  }
  throw error;
}

export function toggleSiteTheme(origin?: ThemeToggleOrigin) {
  const root = document.documentElement;
  const dark = !root.classList.contains("dark");
  let applied = false;
  const apply = () => {
    if (applied) return;
    applied = true;
    root.classList.toggle("dark", dark);
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch (error) {
      if (
        !(error instanceof DOMException) ||
        (error.name !== "SecurityError" && error.name !== "QuotaExceededError")
      ) {
        throw error;
      }
    }
  };

  const prefersReduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (typeof document.startViewTransition === "function" && !prefersReduced) {
    const seq = ++themeTransitionSeq;
    const { x, y } = resolveApertureCenter(origin);
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const maxRadius = Math.ceil(
      Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)),
    );

    root.style.setProperty("--vt-x", `${Math.round(x)}px`);
    root.style.setProperty("--vt-y", `${Math.round(y)}px`);
    root.style.setProperty("--vt-r", `${Math.max(1, maxRadius)}px`);
    root.dataset.themeTransition = "aperture";

    const cleanup = () => {
      // 连点触发新过渡时，旧过渡被中止后绝不能清掉当前激活过渡的标记和圆心变量。
      if (seq !== themeTransitionSeq) return;
      delete root.dataset.themeTransition;
      root.style.removeProperty("--vt-x");
      root.style.removeProperty("--vt-y");
      root.style.removeProperty("--vt-r");
    };

    try {
      const transition = document.startViewTransition(apply);
      if (transition && typeof transition.ready?.catch === "function") {
        void transition.ready.catch(ignoreSkippedViewTransition);
      }
      if (transition && typeof transition.finished?.then === "function") {
        void transition.finished.then(cleanup, cleanup);
      } else {
        cleanup();
      }
    } catch {
      cleanup();
      apply();
    }
  } else {
    themeTransitionSeq += 1;
    apply();
  }
}
