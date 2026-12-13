import type { Metadata, Viewport } from "next";

import { ThemeProvider, ThemeScript } from "@/components/ui/Theme";
import { ToastProvider } from "@/components/ui/Toast";

import "./globals.css";

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? "DesignSeries Portal";

export const metadata: Metadata = {
  title: {
    default: APP_NAME,
    template: `%s · ${APP_NAME}`,
  },
  description:
    "Attendance, worklogs, sprint tasks, gate passes and programme analytics for the DesignSeries cohort.",
  applicationName: APP_NAME,
  icons: {
    icon: [
      { url: "/brand/designseries-square.png", sizes: "512x512", type: "image/png" },
      { url: "/brand/designseries-logo.png", type: "image/png" },
    ],
    shortcut: "/brand/designseries-square.png",
    apple: "/brand/designseries-square.png",
  },
  appleWebApp: { capable: true, title: "DesignSeries", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  manifest: "/manifest.webmanifest",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1020" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Applies the stored theme before first paint — no flash on reload. */}
        <ThemeScript />
        {/* Preload critical local Google Sans Text fonts */}
        <link
          rel="preload"
          href="/fonts/GoogleSansText-Regular.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/GoogleSansText-Medium.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/GoogleSansText-Bold.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-[10px] focus:bg-[var(--color-brand-blue)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
        >
          Skip to main content
        </a>
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
