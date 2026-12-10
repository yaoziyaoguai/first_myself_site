import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const OG_SIZE = { width: 1200, height: 630 };
const font = readFile(
  join(process.cwd(), "src/assets/og/NotoSansSC-Semibold.woff"),
);

export async function createOpenGraphImage(
  title: string,
  detail: string,
  cacheControl?: string,
) {
  const headline = title.length > 90 ? `${title.slice(0, 89)}…` : title;
  const fontSize = headline.length > 52 ? 50 : headline.length > 34 ? 62 : 74;

  return new ImageResponse(
    (
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          background:
            "radial-gradient(circle at 86% 22%, rgba(37, 99, 235, 0.28), rgba(11, 14, 22, 0) 54%), linear-gradient(180deg, #0e121c 0%, #090c13 100%)",
          color: "#f3f6fb",
          padding: "52px 68px 46px",
          fontFamily: "Noto Sans SC",
          fontWeight: 600,
        }}
      >
        {/* 精密光学框线与四角游标分划板 */}
        <div
          style={{
            position: "absolute",
            top: 24,
            right: 24,
            bottom: 24,
            left: 24,
            border: "1px solid rgba(148, 163, 184, 0.16)",
            borderRadius: 14,
            display: "flex",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 24,
            left: 68,
            width: 180,
            height: 2,
            background: "linear-gradient(90deg, #3b82f6, #60a5fa, transparent)",
            display: "flex",
          }}
        />

        {/* 顶部仪器铭牌栏 */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 18,
              color: "#94a3b8",
              fontSize: 19,
              letterSpacing: 3,
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 60,
                height: 44,
                color: "#f8fafc",
                background: "#161d2e",
                border: "1px solid rgba(96, 165, 250, 0.42)",
                borderRadius: 8,
                letterSpacing: 0,
                fontSize: 20,
              }}
            >
              [JW]
            </span>
            <span>JINKUN WANG · PRECISION MONOGRAPH</span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "8px 16px",
              borderRadius: 999,
              background: "rgba(22, 29, 46, 0.85)",
              border: "1px solid rgba(148, 163, 184, 0.22)",
              color: "#cbd5e1",
              fontSize: 16,
              letterSpacing: 2,
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 999,
                background: "#10b981",
                display: "flex",
              }}
            />
            <span>264° OKLCH</span>
          </div>
        </div>

        {/* 核心标题区 */}
        <div
          lang="zh-CN"
          style={{
            display: "flex",
            alignItems: "center",
            flexGrow: 1,
            maxWidth: 1020,
            fontSize,
            lineHeight: 1.24,
            letterSpacing: -1,
            color: "#f8fafc",
          }}
        >
          {headline}
        </div>

        {/* 底部版记刻度栏 */}
        <div
          lang="zh-CN"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(148, 163, 184, 0.22)",
            paddingTop: 20,
            fontSize: 21,
            letterSpacing: 1,
            color: "#94a3b8",
          }}
        >
          <span>{detail || "DATA RELIABILITY · AI EVALUATION · AGENT HARNESS"}</span>
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              color: "#60a5fa",
            }}
          >
            <span>wangjinkun333.me</span>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#60a5fa"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 17L17 7" />
              <path d="M8 7h9v9" />
            </svg>
          </span>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts: [
        {
          name: "Noto Sans SC",
          data: await font,
          weight: 600,
          style: "normal",
        },
      ],
      headers: cacheControl ? { "Cache-Control": cacheControl } : undefined,
    },
  );
}
