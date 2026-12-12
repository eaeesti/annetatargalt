// Errors in visitors' browsers, reported if the build has a DSN
// (utils/error-reporting). The reporting code loads once the browser has a
// moment to spare after the page's first paint, not after every image and
// frame has loaded, which a slow one could hold back for good. An error
// before then isn't reported, but for one React catches (ErrorScreen).
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  // Its code can be gone after a deploy, on a page opened before it
  const start = () =>
    void import("@/utils/browser-error-reporting").then(
      ({ startBrowserReporting }) => startBrowserReporting(dsn),
      () => {},
    );
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(start, { timeout: 3000 });
  } else {
    setTimeout(start, 1000);
  }
}
