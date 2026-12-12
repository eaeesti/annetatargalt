// Errors in visitors' browsers, reported if the build has a DSN
// (utils/error-reporting). The reporting code loads once the page has, so it
// doesn't hold back the first paint; an error before then isn't reported.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  const start = () =>
    void import("@/utils/browser-error-reporting").then(
      ({ startBrowserReporting }) => startBrowserReporting(dsn),
    );
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
