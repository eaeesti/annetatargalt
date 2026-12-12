import { afterEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  captureConsoleIntegration: vi.fn(() => ({ name: "CaptureConsole" })),
  withScope: vi.fn((run: (scope: { addBreadcrumb: () => void }) => void) =>
    run({ addBreadcrumb: vi.fn() }),
  ),
  flush: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("@sentry/node", () => sdk);

import { startErrorReporting } from "../error-reporting";

/** A Strapi with only what the reporting touches */
function fakeStrapi() {
  const logged: unknown[][] = [];
  const httpServer = { listening: true, close: vi.fn() };
  const strapi = {
    log: { error: (...args: unknown[]) => void logged.push(args) },
    stop: vi.fn(),
    server: { httpServer },
  };
  return { strapi, logged };
}

// Vitest's own listener stays: only the ones the reporting added go
const vitestListeners = process.listeners("unhandledRejection");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  for (const listener of process.listeners("unhandledRejection")) {
    if (!vitestListeners.includes(listener)) {
      process.removeListener("unhandledRejection", listener);
    }
  }
});

describe("reporting what Strapi logs", () => {
  it("doesn't start, or load the SDK's work, without a DSN", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const { strapi } = fakeStrapi();
    const error = strapi.log.error;
    await startErrorReporting(strapi);
    expect(sdk.init).not.toHaveBeenCalled();
    expect(strapi.log.error).toBe(error);
  });

  it("sends a logged error as it was, with what was said about it, and still logs it", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi, logged } = fakeStrapi();
    await startErrorReporting(strapi);
    const error = new TypeError("boom", { cause: new Error("why") });
    strapi.log.error("Failed to send email", error);
    expect(sdk.captureException).toHaveBeenCalledWith(error);
    expect(sdk.captureMessage).not.toHaveBeenCalled();
    expect(logged).toEqual([["Failed to send email", error]]);
  });

  it("sends a message logged on its own", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi } = fakeStrapi();
    await startErrorReporting(strapi);
    strapi.log.error("Donation 5's email wasn't sent");
    expect(sdk.captureMessage).toHaveBeenCalledWith(
      "Donation 5's email wasn't sent",
      "error",
    );
  });

  it("leaves scanners' probes out", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi } = fakeStrapi();
    await startErrorReporting(strapi);
    strapi.log.error(new Error("Malicious Path"));
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it("sends what's waiting before a failed start stops Strapi", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi } = fakeStrapi();
    const stop = strapi.stop;
    await startErrorReporting(strapi);
    strapi.stop(1);
    // It serves nothing more meanwhile
    expect(strapi.server.httpServer.close).toHaveBeenCalled();
    await vi.waitFor(() => expect(stop).toHaveBeenCalledWith(1));
    expect(sdk.flush).toHaveBeenCalled();
  });
});
