// Errors in visitors' browsers, reported if the build has a DSN
// (utils/error-reporting). The reporting code loads only when the page's
// first error happens, so a visit without one downloads and runs none of
// it: that error, and any while it loads, are handed to it, and it reports
// the rest itself. Errors React catches go through ErrorScreen.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  const waiting: unknown[] = [];
  let loading = false;
  const hold = (error: unknown) => {
    waiting.push(error);
    if (loading) return;
    loading = true;
    import("@/utils/browser-error-reporting")
      .then(({ reportBrowserErrors }) => {
        window.removeEventListener("error", onError);
        window.removeEventListener("unhandledrejection", onRejection);
        reportBrowserErrors(dsn, waiting.splice(0));
      })
      // Its code can be gone after a deploy, on a page opened before it
      .catch(() => {});
  };
  const onError = (event: ErrorEvent) => hold(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => hold(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
}
