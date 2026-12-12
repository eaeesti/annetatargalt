import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// The Content Security Policy is set per response in proxy.ts, with a nonce.
const securityHeaders = [
  // Never in a frame, as frame-ancestors 'none' says for newer browsers
  { key: "X-Frame-Options", value: "DENY" },
  // Prevent MIME-type sniffing
  { key: "X-Content-Type-Options", value: "nosniff" },
  // No referrer info to external sites
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Disable browser features not needed by the admin panel
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  // A server with only the files it needs, for the Docker image
  output: "standalone",
  poweredByHeader: false,
  // Only the server's errors are reported (lib/error-reporting.ts), so the
  // browser's source maps aren't made for uploading
  productionBrowserSourceMaps: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

// With an error service's address in the build (lib/error-reporting.ts), the
// server's source maps go to it, for readable stack traces, when the build has
// a token for it (a secret in CI). Nothing of the SDK's own tracing is built
// in. Without one, the build is as it would be without the SDK.
const errorReportingUrl = process.env.SENTRY_URL;

export default errorReportingUrl
  ? withSentryConfig(nextConfig, {
      sentryUrl: errorReportingUrl,
      // Bugsink has no organizations, and takes this name for none
      org: "bugsinkhasnoorgs",
      project: process.env.SENTRY_PROJECT ?? "admin",
      authToken: process.env.SENTRY_AUTH_TOKEN,
      // The server's only: only its errors are reported
      sourcemaps: {
        disable: !process.env.SENTRY_AUTH_TOKEN,
        assets: [".next/server/**"],
      },
      release: { create: false, inject: false },
      buildTimeInstrumentation: false,
      telemetry: false,
      silent: true,
    })
  : nextConfig;
