import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toggleSiteTheme } from "@/lib/siteTheme";

describe("toggleSiteTheme optical aperture transition", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });
    document.documentElement.className = "";
    delete document.documentElement.dataset.themeTransition;
    document.documentElement.removeAttribute("style");
    vi.stubGlobal("innerWidth", 1200);
    vi.stubGlobal("innerHeight", 800);
  });

  afterEach(() => {
    delete (document as Partial<Document>).startViewTransition;
    vi.unstubAllGlobals();
  });

  it("computes pointer aperture coordinates and cleans up after ViewTransition finishes", async () => {
    let finishTransition!: () => void;
    const finished = new Promise<void>((resolve) => {
      finishTransition = resolve;
    });

    const startSpy = vi.fn((cb: () => void) => {
      expect(document.documentElement.dataset.themeTransition).toBe("aperture");
      expect(document.documentElement.style.getPropertyValue("--vt-x")).toBe("1100px");
      expect(document.documentElement.style.getPropertyValue("--vt-y")).toBe("28px");
      const radius = Number.parseInt(
        document.documentElement.style.getPropertyValue("--vt-r"),
        10,
      );
      expect(radius).toBe(Math.ceil(Math.hypot(1100, 772)));
      cb();
      return { finished };
    });

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      writable: true,
      value: startSpy,
    });
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));

    toggleSiteTheme({ clientX: 1100, clientY: 28 });

    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(store.get("theme")).toBe("dark");

    finishTransition();
    await finished;
    await Promise.resolve();

    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--vt-x")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--vt-r")).toBe("");
  });

  it("falls back to trigger element center on keyboard activation (clientX=0, clientY=0)", () => {
    const startSpy = vi.fn((cb: () => void) => {
      cb();
      return { finished: Promise.resolve() };
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      writable: true,
      value: startSpy,
    });
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));

    const button = document.createElement("button");
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(
      new DOMRect(980, 12, 44, 44),
    );

    toggleSiteTheme({ clientX: 0, clientY: 0, currentTarget: button });

    expect(document.documentElement.style.getPropertyValue("--vt-x")).toBe("1002px");
    expect(document.documentElement.style.getPropertyValue("--vt-y")).toBe("34px");
  });

  it("bypasses startViewTransition when prefers-reduced-motion is enabled", () => {
    const startSpy = vi.fn();
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      writable: true,
      value: startSpy,
    });
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));

    toggleSiteTheme({ clientX: 500, clientY: 40 });

    expect(startSpy).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });
});
