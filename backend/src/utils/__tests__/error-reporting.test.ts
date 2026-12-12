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
  const strapi = {
    log: { error: (...args: unknown[]) => void logged.push(args) },
    stop: vi.fn(),
  };
  return { strapi, logged };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  process.removeAllListeners("unhandledRejection");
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
    await strapi.stop(1);
    expect(sdk.flush).toHaveBeenCalled();
    expect(stop).toHaveBeenCalledWith(1);
  });
});
