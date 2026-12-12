import { afterEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  captureConsoleIntegration: vi.fn(() => ({ name: "CaptureConsole" })),
  flush: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("@sentry/node", () => sdk);

import { LOGGED_MESSAGE } from "../error-scrubbing";
import {
  described,
  startErrorReporting,
  stopServing,
} from "../error-reporting";

/** A Strapi with only what the reporting touches */
function fakeStrapi() {
  const logged: unknown[][] = [];
  const strapi = {
    log: {
      error: (...args: unknown[]) => void logged.push(args),
      warn: vi.fn(),
    },
    server: { httpServer: { listening: true, close: vi.fn() } },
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
  it("doesn't start without a DSN", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const { strapi } = fakeStrapi();
    const error = strapi.log.error;
    await startErrorReporting(strapi);
    expect(sdk.init).not.toHaveBeenCalled();
    expect(strapi.log.error).toBe(error);
  });

  it("lets Strapi start without it if it can't start", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    sdk.init.mockImplementationOnce(() => {
      throw new Error("broken");
    });
    const { strapi } = fakeStrapi();
    await expect(startErrorReporting(strapi)).resolves.toBeUndefined();
    expect(strapi.log.warn).toHaveBeenCalled();
  });

  it("logs, then sends a logged error as the error it was", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi, logged } = fakeStrapi();
    await startErrorReporting(strapi);
    const error = new TypeError("boom", { cause: new Error("why") });
    strapi.log.error("Failed to send email", error);
    expect(logged).toEqual([["Failed to send email", error]]);
    expect(sdk.captureException).toHaveBeenCalledWith(error);
    expect(sdk.captureMessage).not.toHaveBeenCalled();
  });

  it("sends a logged message as only that something was logged", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi } = fakeStrapi();
    await startErrorReporting(strapi);
    strapi.log.error("Donation 5's email to Jaan Tamm wasn't sent");
    expect(sdk.captureMessage).toHaveBeenCalledWith(LOGGED_MESSAGE, "error");
  });

  it("still logs when the reporting fails", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi, logged } = fakeStrapi();
    await startErrorReporting(strapi);
    sdk.captureException.mockImplementationOnce(() => {
      throw new Error("SDK broke");
    });
    const error = new Error("real");
    expect(() => strapi.log.error(error)).not.toThrow();
    expect(logged).toEqual([[error]]);
  });

  it("leaves scanners' probes out", async () => {
    vi.stubEnv("SENTRY_DSN", "https://key@errors.example.org/1");
    const { strapi } = fakeStrapi();
    await startErrorReporting(strapi);
    strapi.log.error(new Error("Malicious Path"));
    expect(sdk.captureException).not.toHaveBeenCalled();
  });
});

describe("an unhandled rejection", () => {
  it("is logged as what it was, without a query's values, and where", () => {
    const error = new TypeError("Cannot read properties of undefined");
    error.stack =
      "TypeError: Cannot read properties of undefined\n    at create (/app/dist/src/db/donors.js:9:3)";
    expect(described(error)).toBe(
      "Cannot read properties of undefined\n    at create (/app/dist/src/db/donors.js:9:3)",
    );
  });

  it("is logged even if it can't be printed", () => {
    expect(described(Object.create(null))).toBe(
      "a reason that can't be printed",
    );
  });

  it("stops the server taking requests, and lets the ones under way finish first", async () => {
    let closed = () => {};
    const httpServer = {
      listening: true,
      close: vi.fn((done: () => void) => {
        closed = done;
      }),
      closeIdleConnections: vi.fn(),
    };
    let stopped = false;
    const stopping = stopServing({
      log: { error: () => {}, warn: () => {} },
      server: { httpServer },
    }).then(() => {
      stopped = true;
    });
    expect(httpServer.close).toHaveBeenCalled();
    expect(httpServer.closeIdleConnections).toHaveBeenCalled();
    await Promise.resolve();
    expect(stopped).toBe(false);
    closed();
    await stopping;
    expect(stopped).toBe(true);
  });
});
