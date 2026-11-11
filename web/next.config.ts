import type { NextConfig } from "next";

const apiServerUrl = process.env.API_SERVER_URL?.replace(/\/+$/, "");

if (!apiServerUrl) {
  console.warn(
    "[linkvault] API_SERVER_URL is not set — /api/* will not be proxied and every " +
      "API call will 404 against Next.js. Set it at build time (the rewrite is " +
      "baked into the routes manifest).",
  );
}

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.1.3"],

  /**
   * The browser always talks to this app's own origin (`NEXT_PUBLIC_API_URL=/api`).
   * `/api/*` is proxied server-side to `API_SERVER_URL`, which keeps the httpOnly
   * `refreshToken` cookie first-party and immune to third-party cookie blocking.
   *
   * Without this rewrite every `/api/*` request 404s against Next.js itself.
   */
  async rewrites() {
    if (!apiServerUrl) return [];
    return [{ source: "/api/:path*", destination: `${apiServerUrl}/:path*` }];
  },
};

export default nextConfig;
