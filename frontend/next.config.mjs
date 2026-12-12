import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// The public site renders CMS markdown written by Strapi editors on every
// page, the donation form included. rehype-sanitize in Markdown.tsx is what
// stops a script being injected there; this policy is the second layer, and
// its job is to limit what injected script could *achieve* if the first layer
// were ever bypassed.
//
// Note the honest limitation: Next streams its RSC payload through inline
// <script> blocks, so 'unsafe-inline' has to stay in script-src. Removing it
// would mean issuing a nonce per request, which forces every page to render
// dynamically and gives up static generation on a content site. So this does
// NOT stop an injected inline script from running. What it does do is take
// away the places such a script could send anything: connect-src and img-src
// deny every host except this org's own, form-action stops a rewritten form
// posting elsewhere, and frame-ancestors lets no one but
// Strapi's editor frame the site.
// Exfiltration, not execution, is what this buys.
//
// Every entry below was derived from what the live pages actually load.
//
// The Strapi origin is read from the same variable the browser code uses
// rather than hard-coded, so that local dev (127.0.0.1:1337) and any preview
// environment get a policy that matches where they actually call. Hard-coding
// production here would silently break every client-side fetch in dev, and
// CSP failures surface only in the browser console — exactly the kind of
// breakage nobody notices until a donor hits it.
const strapiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_STRAPI_API_URL ?? "").origin;
  } catch {
    return "https://strapi.annetatargalt.ee";
  }
})();

// Dev needs two things production must never have. React's development build
// calls eval() to rebuild callstacks across environments, and the bundler emits
// eval-wrapped modules for source maps, so script-src needs 'unsafe-eval'; HMR
// talks over a websocket, which not every browser treats as covered by 'self'.
// Both are added only here, so the policy served to donors stays unchanged and
// `next build && next start` locally still exercises the real one.
const isDev = process.env.NODE_ENV !== "production";

// Strapi's Preview button shows a page, draft or published, in a frame in
// Strapi's editor, so Strapi may frame the site, and no one else. Locally the
// editor may be open at localhost or at 127.0.0.1, whichever
// NEXT_PUBLIC_STRAPI_API_URL names, and a browser counts them as two origins.
const frameAncestors = (() => {
  const url = new URL(strapiOrigin);
  if (!isDev || !["localhost", "127.0.0.1"].includes(url.hostname)) {
    return strapiOrigin;
  }
  return ["localhost", "127.0.0.1"]
    .map((host) => `${url.protocol}//${host}:${url.port}`)
    .join(" ");
})();

// Errors from visitors' browsers go to the error service named by the DSN
// (utils/error-reporting.ts), when the build has one.
const errorReportingOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").origin;
  } catch {
    return null;
  }
})();

const scriptSrc = ["'self'", "'unsafe-inline'", isDev && "'unsafe-eval'"];

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSrc.filter(Boolean).join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  // Cloudinary serves CMS images; placehold.co is configured in images below.
  "img-src 'self' data: blob: https://res.cloudinary.com https://placehold.co",
  "media-src 'self' https://res.cloudinary.com",
  "font-src 'self' data:",
  // Client components call Strapi directly (donate, donateForeign, contact,
  // stats, decode), and Umami's and Plausible's trackers, copies served from
  // here, send their events to the backend's domain too. Errors go to the
  // error service, if there is one.
  `connect-src 'self' ${strapiOrigin}${errorReportingOrigin ? ` ${errorReportingOrigin}` : ""}${isDev ? " ws:" : ""}`,
  // The cause pages embed charts, and iframe is the one tag added to the
  // sanitiser's allowlist. The sanitiser cannot police where an iframe points,
  // so this is what confines it to the chart host.
  "frame-src https://ourworldindata.org",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${frameAncestors}`,
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
];

/** @type {import("next").NextConfig} */
const nextConfig = {
  // A server with only the files it needs, for the Docker image
  output: "standalone",

  // Cached pages in memory, with a cap (cache-handler.mjs). Next's default
  // would also keep each one on disk, with none.
  cacheHandler: `${__dirname}/cache-handler.mjs`,
  cacheMaxMemorySize: 0,

  // No "X-Powered-By: Next.js": nobody needs it, and it tells scanners which
  // advisories to try. The admin panel's config says the same.
  poweredByHeader: false,

  // The share cards' fonts and logo (utils/share-card-image.tsx), which are
  // read from disk rather than imported, so nothing would put them in the
  // server's build otherwise.
  outputFileTracingIncludes: {
    "/og/**": [
      "./node_modules/@fontsource/inter/files/inter-latin-{,ext-}{400,700}-normal.woff",
      "./assets/share-card/logo.png",
    ],
  },

  // This app sits next to a repo-root lockfile as well as its own. Turbopack,
  // which builds by default from Next 16, walks up to the outermost lockfile
  // and would take the repo root as the project root — which resolves every
  // page relative to the wrong directory and fails the build outright. Say
  // which directory is actually the root.
  turbopack: {
    root: __dirname,
  },

  // Enable React Compiler for automatic memoization
  reactCompiler: true,

  experimental: {
    // The stylesheet goes into each page's <head> instead of being linked.
    // A linked one holds back the first paint until it has downloaded, a
    // round trip that cost the landing page over a second on a slow phone
    // connection. Tailwind keeps the whole site's CSS small enough to repeat
    // in every page, which is the case this is meant for.
    inlineCss: true,
  },

  images: {
    // AVIF where the browser takes it: about half the size of WebP for the
    // same photo.
    formats: ["image/avif", "image/webp"],
    // Next serves only the qualities listed. 60 is for photos under the dark
    // overlays of the hero and blog headers.
    qualities: [60, 75],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "placehold.co",
      },
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [
      {
        source: "/heategevused",
        destination: "/kuhu-annetada",
        permanent: false,
      },
      {
        source: "/meetod",
        destination: "/kuhu-annetada",
        permanent: false,
      },
      {
        source: "/tulumaks",
        destination: "/kkk",
        permanent: false,
      },
      // The income calculator was a site of its own, on a subdomain that now
      // points here: all of it goes to the calculator's page.
      {
        source: "/:path*",
        has: [{ type: "host", value: "kuirikassaoled.annetatargalt.ee" }],
        destination: "https://annetatargalt.ee/kui-rikas-sa-oled",
        permanent: true,
      },
    ];
  },
};

// With an error service (utils/error-reporting.ts), the build's source maps go
// to it, for readable stack traces, when the build has a token for it (a
// secret in CI): uploaded, then deleted, so no visitor gets them. Nothing of
// the SDK's own tracing is built in. Without an error service, the build is
// as it would be without the SDK.
export default errorReportingOrigin
  ? (await import("@sentry/nextjs/config")).withSentryConfig(nextConfig, {
      sentryUrl: errorReportingOrigin,
      // Bugsink has no organizations, and takes this name for none
      org: "bugsinkhasnoorgs",
      project: process.env.SENTRY_PROJECT ?? "site",
      authToken: process.env.SENTRY_AUTH_TOKEN,
      sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
      // No release in the browser's code: its files would change name with
      // every commit, and returning visitors download them again
      release: { create: false, inject: false },
      buildTimeInstrumentation: false,
      // Visitors download none of the SDK's tracing or debugging code
      bundleSizeOptimizations: {
        excludeTracing: true,
        excludeDebugStatements: true,
      },
      telemetry: false,
      silent: true,
    })
  : nextConfig;
