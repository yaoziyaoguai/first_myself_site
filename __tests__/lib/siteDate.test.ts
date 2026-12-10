import { describe, expect, it } from "vitest";
import { formatSiteDate, formatSiteDateTime } from "@/lib/siteDate";

describe("formatSiteDate & formatSiteDateTime", () => {
  it("keeps an Asia/Shanghai publication date on the intended calendar day", () => {
    expect(formatSiteDate("2026-08-23")).toBe("2026-08-23");
    expect(formatSiteDate("2026-08-23T00:00:00+08:00")).toBe("2026-08-23");
    expect(formatSiteDate("2026-08-22T16:00:00.000Z")).toBe("2026-08-23");
  });

  it("formats comment timestamps deterministically in Asia/Shanghai 24-hour format across server and browser timezones", () => {
    expect(formatSiteDateTime("2026-08-23T10:05:00.000Z")).toBe(
      "2026-08-23 18:05",
    );
    expect(formatSiteDateTime("2026-08-23T16:00:00.000Z")).toBe(
      "2026-08-24 00:00",
    );
    expect(formatSiteDateTime("not-a-date")).toBe("");
  });

  it("returns an empty value for an invalid date", () => {
    expect(formatSiteDate("not-a-date")).toBe("");
  });
});
