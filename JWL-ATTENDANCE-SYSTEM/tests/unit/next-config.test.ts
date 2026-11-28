import { describe, expect, it, vi } from "vitest";
import nextConfig from "@/next.config";

describe("production response security headers", () => {
  it("sets restrictive browser headers and HSTS in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      const routes = await nextConfig.headers?.();
      const appHeaders = routes?.find((route) => route.source === "/:path*")
        ?.headers;

      expect(appHeaders).toEqual(
        expect.arrayContaining([
          {
            key: "Content-Security-Policy",
            value:
              "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), geolocation=(self), microphone=()",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ]),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
