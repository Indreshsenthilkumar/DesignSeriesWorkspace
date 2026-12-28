import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  // Prisma ships WebAssembly engines for every database it supports. This app runs on Node
  // with the native Postgres engine, so they are never loaded. Leaving them out keeps over
  // 50 MB (uncompressed) out of every stored deployment (Vercel Functions Storage, 10 GB on Hobby).
  // Remove this if the app ever moves to the Edge runtime or a Prisma driver adapter.
  outputFileTracingExcludes: {
    "/*": [
      "node_modules/@prisma/client/runtime/*.wasm-base64.*",
      "node_modules/.prisma/client/*.wasm",
    ],
  },
  experimental: {
    // Reuse a visited dynamic page from the client cache for 30s instead of calling the
    // server again (tab-hopping between sections was a function invocation per click).
    // router.refresh() after a mutation still clears this cache, so writes show at once.
    staleTimes: { dynamic: 30 },
  },
  async headers() {
    // Logos, icons and fonts rarely change: let browsers keep them for a day instead of
    // asking the server again on every page. Rename a file to replace it at once.
    const staticFiles = {
      key: "Cache-Control",
      value: "public, max-age=86400, stale-while-revalidate=604800",
    };
    return [
      { source: "/brand/:path*", headers: [staticFiles] },
      { source: "/icons/:path*", headers: [staticFiles] },
      { source: "/fonts/:path*", headers: [staticFiles] },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
