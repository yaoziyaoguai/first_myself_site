// @vitest-environment node
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it } from "vitest";
import { preparePublicHtml } from "@/lib/interactive-html/profile";

const opened = [];
function open(name) {
  const html = readFileSync(
    `docs/article-updates/governance-longform-03/interactive/${name}.html`,
    "utf8",
  );
  expect(preparePublicHtml(Buffer.from(html), { adapt: false }).ok).toBe(true);
  const dom = new JSDOM(html, {
    runScripts: "dangerously",
  });
  opened.push(dom);
  const document = dom.window.document;
  const change = (selector, value) => {
    const element = document.querySelector(selector);
    if (element.type === "checkbox") element.checked = value;
    else element.value = value;
    element.dispatchEvent(
      new dom.window.Event(element.type === "range" ? "input" : "change", {
        bubbles: true,
      }),
    );
  };
  return {
    window: dom.window,
    document,
    change,
    click: (selector) => document.querySelector(selector).click(),
  };
}
afterEach(() => {
  for (const dom of opened.splice(0)) dom.window.close();
});

describe("article interactive explanations", () => {
  it("separates runtime recovery, validated output, and consumer evidence over time", () => {
    const { document, click } = open("delivery-timeline");
    expect(document.querySelector("#run output").textContent).toBe("正常成功");
    expect(document.querySelector("#conclusion").dataset.delivered).toBe(
      "false",
    );
    click("#next");
    expect(document.querySelector("#artifact output").textContent).toBe(
      "产出已校验",
    );
    expect(document.querySelector("#consumer output").textContent).toBe(
      "尚无证据",
    );
    click("#next");
    expect(document.querySelector("#conclusion").dataset.delivered).toBe(
      "true",
    );
    expect(document.querySelector("#clock").textContent).toBe("09:57");
  });
  it("retains confirmed output evidence after a later runtime failure, and forgets future evidence when scrubbing back", () => {
    const { document, change } = open("delivery-timeline");
    change("#scenario", "regressed");
    expect(document.querySelector("#run output").textContent).toBe("失败");
    expect(document.querySelector("#conclusion").dataset.delivered).toBe(
      "true",
    );
    change("#minute", "9");
    expect(document.querySelector("#run output").textContent).toBe("尚无证据");
    expect(document.querySelector("#conclusion").dataset.delivered).toBe(
      "false",
    );
  });
  it.each(["forced", "open"])(
    "does not invent delivery evidence for %s",
    (scenario) => {
      const { document, change } = open("delivery-timeline");
      change("#scenario", scenario);
      change("#minute", "60");
      expect(document.querySelector("#conclusion").dataset.delivered).toBe(
        "false",
      );
      expect(document.querySelector("#artifact output").textContent).toBe(
        "尚无证据",
      );
    },
  );
  it("executes the dated dependency chain only after its upstream evidence exists", () => {
    const { document, change, click } = open("dependency-steps");
    expect(document.querySelector("#b").dataset.state).toBe("pending");
    click("#step");
    expect(document.querySelector("#b").dataset.state).toBe("done");
    expect(document.querySelector("#c").dataset.state).toBe("pending");
    click("#step");
    expect(document.querySelector("#c").dataset.state).toBe("done");
    change("#seed", false);
    click("#step");
    expect(document.querySelector("#b").dataset.state).toBe("blocked");
    expect(document.querySelector("#c").dataset.state).toBe("blocked");
  });
  it("draws a real two-object waiting cycle that repeated execution cannot complete", () => {
    const { document, click } = open("dependency-steps");
    click('button[data-mode="cycle"]');
    click("#step");
    click("#step");
    expect(document.querySelector("#a strong").textContent).toBe("A[D]");
    expect(document.querySelector("#b strong").textContent).toBe("B[D]");
    expect(document.querySelector("#a").dataset.state).toBe("blocked");
    expect(document.querySelector("#b").dataset.state).toBe("blocked");
    expect(document.querySelector("#edge1").getAttribute("d")).toContain("C");
    expect(document.querySelector("#edge2").getAttribute("d")).toContain("C");
    expect(document.querySelector("#seed").disabled).toBe(true);
  });
  it.each(["delivery-timeline", "dependency-steps"])(
    "switches dual-theme tokens only when event.source is window.parent and measures body box height for %s",
    (name) => {
      const html = readFileSync(
        `docs/article-updates/governance-longform-03/interactive/${name}.html`,
        "utf8",
      );
      // 确认测量的是 document.body.getBoundingClientRect().height，不再引用会被视口锁死的 documentElement.scrollHeight
      expect(html).toContain("document.body.getBoundingClientRect().height");
      expect(html).not.toContain("documentElement.scrollHeight");

      const { window, document } = open(name);
      // 非 window.parent 的伪造消息来源必须被拒绝
      window.dispatchEvent(
        new window.MessageEvent("message", {
          source: null,
          data: { type: "host-theme", theme: "dark" },
        }),
      );
      expect(document.documentElement.dataset.theme).toBeUndefined();

      // 来自真实 window.parent 的主题同步消息正常生效
      window.dispatchEvent(
        new window.MessageEvent("message", {
          source: window.parent,
          data: { type: "host-theme", theme: "dark" },
        }),
      );
      expect(document.documentElement.dataset.theme).toBe("dark");
      window.dispatchEvent(
        new window.MessageEvent("message", {
          source: window.parent,
          data: { type: "host-theme", theme: "light" },
        }),
      );
      expect(document.documentElement.dataset.theme).toBe("light");

      // 模拟 CSSOM View 规范下 documentElement.scrollHeight 卡在 851px 高水位时，收起 <details> 仍能按 body 实际盒高回缩到 668px
      const parentPostMessage = [];
      Object.defineProperty(window, "parent", {
        configurable: true,
        value: {
          postMessage: (payload) => parentPostMessage.push(payload),
        },
      });
      Object.defineProperty(document.documentElement, "scrollHeight", {
        configurable: true,
        get: () => 851,
      });
      let currentBodyHeight = 668;
      document.body.getBoundingClientRect = () => ({
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 736,
        bottom: currentBodyHeight,
        width: 736,
        height: currentBodyHeight,
        toJSON: () => ({}),
      });

      const details = document.querySelector("details");
      details.dispatchEvent(new window.Event("toggle"));
      currentBodyHeight = 851;
      details.dispatchEvent(new window.Event("toggle"));
      currentBodyHeight = 668;
      details.dispatchEvent(new window.Event("toggle"));

      expect(parentPostMessage).toEqual([
        { type: "interactive-resize", height: 668 },
        { type: "interactive-resize", height: 851 },
        { type: "interactive-resize", height: 668 },
      ]);
    },
  );
});
