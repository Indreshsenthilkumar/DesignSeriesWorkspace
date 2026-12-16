"use client";

import { useEffect } from "react";

/**
 * Root-level fallback boundary for errors thrown inside RootLayout
 * (e.g., ThemeProvider or ToastProvider), which bypass `src/app/error.tsx`.
 * Uses self-contained styles so it renders even if CSS or theme state failed.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[root]", error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "24px",
          background: "#f8fafd",
          color: "#1f1f1f",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        }}
      >
        <main
          style={{
            width: "100%",
            maxWidth: "420px",
            background: "#ffffff",
            border: "1px solid #dadce0",
            borderRadius: "16px",
            padding: "28px 24px",
            textAlign: "center",
            boxShadow: "0 4px 16px rgba(60, 64, 67, 0.12)",
          }}
        >
          <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700 }}>
            Something went wrong
          </h1>
          <p style={{ margin: "12px 0 0", fontSize: "14px", lineHeight: 1.5, color: "#444746" }}>
            DesignSeries Portal could not finish loading. Try reloading the page, or sign in again.
          </p>
          {error.digest ? (
            <p style={{ margin: "12px 0 0", fontSize: "11px", color: "#747775" }}>
              Reference: {error.digest}
            </p>
          ) : null}
          <div
            style={{
              marginTop: "20px",
              display: "flex",
              justifyContent: "center",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={reset}
              style={{
                height: "42px",
                padding: "0 18px",
                borderRadius: "10px",
                border: "none",
                background: "#1a73e8",
                color: "#ffffff",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <a
              href="/login"
              style={{
                display: "inline-flex",
                alignItems: "center",
                height: "42px",
                padding: "0 18px",
                borderRadius: "10px",
                border: "1px solid #dadce0",
                color: "#1f1f1f",
                textDecoration: "none",
                fontSize: "14px",
                fontWeight: 600,
              }}
            >
              Log in
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
