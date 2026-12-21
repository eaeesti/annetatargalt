const os = require("node:os");
const path = require("node:path");

// A folder for uploads alone, which global::upload-cleanup clears of what
// requests leave behind.
const uploads = path.join(os.tmpdir(), "strapi-uploads");

module.exports = ({ env }) => [
  // Instead of strapi::logger, which logs query strings verbatim — payment
  // order tokens included. See src/middlewares/request-logger.ts.
  "global::request-logger",
  "strapi::errors",
  // Brotli or gzip: the admin's script is several megabytes, and the site's
  // page renders fetch content from here too.
  "strapi::compression",
  // Strapi's own upload endpoint stays shut, even to a full-access token.
  "global::no-content-upload",
  {
    name: "strapi::security",
    config: {
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          "connect-src": ["'self'", "https:"],
          "img-src": ["'self'", "data:", "blob:", "res.cloudinary.com"],
          "media-src": ["'self'", "data:", "blob:", "res.cloudinary.com"],
          upgradeInsecureRequests: null,
        },
      },
    },
  },
  {
    name: "strapi::cors",
    config: {
      // Strapi's default is `origin: '*'` + `credentials: true` — which it
      // implements by reflecting whatever Origin header the request sent,
      // since a literal `*` can't be combined with credentials. That means
      // it echoes back any origin at all, credentialed. Nothing that calls
      // the content API from a browser (the public frontend's client
      // components) sends cookies, so there's no need for credentials, and
      // the origin list should be the frontend's real origin(s) plus
      // anything added via CORS_ORIGINS (comma-separated — e.g. Vercel
      // preview URLs), not every origin on the internet.
      //
      // Not using env.array() here: it falls back to the default only when
      // the key is entirely absent (lodash `_.has`), not when it's merely
      // empty — a bare `CORS_ORIGINS=` would resolve to `[""]`, which
      // matches no real Origin header and locks out the actual production
      // frontend too. Parse it by hand so blank-or-unset both mean "use the
      // default".
      origin: (() => {
        const raw = env("CORS_ORIGINS", "").trim();
        const configured = raw
          ? raw
              .split(",")
              .map((o) => o.trim())
              .filter(Boolean)
          : [];
        // localhost:3000 is the frontend's own local dev origin — harmless
        // to always allow since no real visitor's browser is ever actually
        // at that origin, and it means dev doesn't silently break every
        // time this list changes.
        return [
          "https://annetatargalt.ee",
          "https://www.annetatargalt.ee", // redirects to the apex today, but costs nothing to allow in case that ever changes
          // Its donation form posts to /api/donateExternal from the browser;
          // the same sites src/utils/return-url.ts sends donors back to.
          "https://efektiivnealtruism.org",
          "https://www.efektiivnealtruism.org",
          "http://localhost:3000",
          ...configured,
        ];
      })(),
      credentials: false,
    },
  },
  "global::rate-limit",
  "strapi::query",
  // statement-import `apply` posts the parsed statement back as JSON (every
  // credit + debit line); a multi-year LHV export is well under 5mb.
  {
    name: "strapi::body",
    config: {
      jsonLimit: "5mb",
      formLimit: "5mb",
      formidable: {
        uploadDir: uploads,
        // A request's files together, like the limits above. formidable's
        // own limit is 200 MB, from anyone, on every path.
        maxFileSize: 5 * 1024 * 1024,
        // koa-body gives formidable only multipart requests. Its other
        // parsers would run too when the type also says "octet-stream", and
        // leave the request unanswered.
        enabledPlugins: ["multipart"],
        // A file sent as "__proto__" isn't listed with the others, for
        // global::upload-cleanup to delete when the request is answered.
        filter: ({ name }) => name !== "__proto__",
      },
    },
  },
  // Deletes every uploaded file, which strapi::body doesn't: see the file.
  { name: "global::upload-cleanup", config: { folder: uploads } },
  // Admin login with Google instead of passwords, once it's configured.
  "global::google-login",
  "strapi::session",
  "strapi::favicon",
  "strapi::public",
];
