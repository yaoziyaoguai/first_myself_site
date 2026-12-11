import type { Metadata } from "next";
import localFont from "next/font/local";
import "../globals.css";
import { isAdmin } from "@/lib/auth";
import { Footer } from "@/components/Footer";
import { IntentPrefetchController } from "@/components/IntentPrefetchController";
import { Navbar } from "@/components/Navbar";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { SITE_URL, siteDefaults } from "@/content/siteDefaults";
import { buildSiteJsonLd, OG_DEFAULT_PATH, serializeJsonLd } from "@/lib/discovery";
import { siteThemeScript } from "@/lib/siteTheme";

const sans = localFont({
  src: "../../src/assets/fonts/Geist-Latin.woff2",
  variable: "--font-geist-sans",
  display: "swap",
  weight: "100 900",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

const mono = localFont({
  src: "../../src/assets/fonts/GeistMono-Latin.woff2",
  variable: "--font-geist-mono",
  display: "optional",
  preload: false,
  adjustFontFallback: false,
  weight: "100 900",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Jinkun Wang · 数据工程与 AI 学习记录",
    template: "%s · Jinkun Wang",
  },
  description: siteDefaults.identity.bio,
  alternates: {
    canonical: "/",
    types: { "application/rss+xml": "/rss.xml" },
  },
  openGraph: {
    title: "Jinkun Wang · 数据工程与 AI 学习记录",
    description: siteDefaults.identity.bio,
    type: "website",
    locale: "zh_CN",
    siteName: "Jinkun Wang",
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: "Jinkun Wang · 数据工程与 AI 学习记录",
    description: siteDefaults.identity.bio,
    images: [OG_DEFAULT_PATH],
  },
};

const SITE_JSON_LD_HTML = serializeJsonLd(buildSiteJsonLd());

export default async function MainRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const admin = await isAdmin();

  return (
    <html
      className={`${sans.variable} ${mono.variable}`}
      data-scroll-behavior="smooth"
      lang="zh-CN"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: siteThemeScript }} />
      </head>
      <body className="flex min-h-screen flex-col antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: SITE_JSON_LD_HTML }}
        />
        <AnalyticsTracker />
        <IntentPrefetchController />
        <a className="skip-link" href="#main-content">
          跳到主要内容
        </a>
        <Navbar admin={admin} />
        <main className="flex-1" id="main-content">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
