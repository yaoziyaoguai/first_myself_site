import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "@/components/Navbar";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/"),
  useRouter: vi.fn(() => ({ push: vi.fn() })),
}));

describe("Navbar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("orders the primary navigation around the reader journey", () => {
    render(<Navbar />);

    const navigation = screen.getByRole("navigation", { name: "主要导航" });
    expect(
      within(navigation)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["首页", "文章", "项目", "关于", "联系"]);
  });

  it("snaps the hover capsule with data-instant on initial enter and glides smoothly across adjacent links", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    render(<Navbar />);
    const navigation = screen.getByRole("navigation", { name: "主要导航" });
    const links = within(navigation).getAllByRole("link");

    // First pointer enter on a right-side item snaps without flying from 0px
    fireEvent.pointerEnter(links[3]!);
    expect(navigation).toHaveAttribute("data-hovering", "true");
    expect(navigation).toHaveAttribute("data-instant", "true");

    // 单层 rAF 仍处于首次绘制之前，必须保持 data-instant；跨过第 2 帧后才恢复过渡动画
    frames.shift()!(16);
    expect(navigation).toHaveAttribute("data-instant", "true");
    frames.shift()!(32);
    expect(navigation).not.toHaveAttribute("data-instant");

    // Moving laterally to another item glides without re-setting data-instant
    fireEvent.pointerEnter(links[1]!);
    expect(navigation).toHaveAttribute("data-hovering", "true");
    expect(navigation).not.toHaveAttribute("data-instant");

    fireEvent.pointerLeave(navigation);
    expect(navigation).not.toHaveAttribute("data-hovering");

    // 键盘焦点离开导航栏后同样必须清理残留胶囊，避免永久停留在最后一项
    fireEvent.focus(links[4]!);
    expect(navigation).toHaveAttribute("data-hovering", "true");
    fireEvent.blur(navigation, { relatedTarget: document.body });
    expect(navigation).not.toHaveAttribute("data-hovering");
  });

  it("closes the mobile menu on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    render(<Navbar />);
    await user.click(screen.getByRole("button", { name: "打开菜单" }));
    expect(
      screen.getByRole("navigation", { name: "移动端导航" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("navigation", { name: "移动端导航" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打开菜单" })).toHaveFocus();
  });
});
