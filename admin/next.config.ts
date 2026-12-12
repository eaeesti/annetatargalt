import type { NextConfig } from "next";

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
  // The server's own source maps, in the image only: with Node's
  // --enable-source-maps (Dockerfile), an error's stack names the source
  // files, for the error reports (lib/error-reporting.ts).
  experimental: { serverSourceMaps: true },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
