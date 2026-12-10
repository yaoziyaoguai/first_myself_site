import { useSyncExternalStore } from "react";
import { vi } from "vitest";

const subscribers = new EventTarget();
const subscribe = (notify: () => void) => {
  subscribers.addEventListener("change", notify);
  return () => subscribers.removeEventListener("change", notify);
};

export function useSearchParams() {
  const query = useSyncExternalStore(subscribe, () => window.location.search);
  return new URLSearchParams(query);
}

const router = {
  replace: (url: string) => window.history.replaceState(null, "", url),
};
export const useRouter = () => router;

export function installArchiveHistory() {
  for (const method of ["pushState", "replaceState"] as const) {
    const write = window.history[method].bind(window.history);
    vi.spyOn(window.history, method).mockImplementation((data, title, url) => {
      write({ ...data, __NA: true }, title, url);
      // App Router 只把应用发起的 URL 写入发布给 useSearchParams 订阅者。
      if (url != null && !data?.__NA) subscribers.dispatchEvent(new Event("change"));
    });
  }
}
