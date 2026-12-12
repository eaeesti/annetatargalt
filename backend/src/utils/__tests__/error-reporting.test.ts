import { describe, it, expect } from "vitest";
import type { ErrorEvent } from "@sentry/node";
import { loggedError, redact, scrubEvent } from "../error-reporting";

describe("what an error report may say", () => {
  it("leaves out addresses, ID codes, IBANs and tokens", () => {
    expect(
      redact(
        "Donation for donor@example.com (49001010000), EE382200221020145685, token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
      ),
    ).toBe("Donation for [email] ([id code]), [iban], token [token]");
  });

  it("leaves out query strings and fragments in addresses", () => {
    expect(redact("GET /aitah?order-token=abc&x=1 failed")).toBe(
      "GET /aitah failed",
    );
    expect(redact("https://example.org/kingi#gift=abc.def")).toBe(
      "https://example.org/kingi",
    );
  });

  it("keeps the rest as it is", () => {
    expect(redact("TypeError: x is not a function (line 12)")).toBe(
      "TypeError: x is not a function (line 12)",
    );
  });

  it("drops the request's body, cookies, headers and query, and the user", () => {
    const event: ErrorEvent = {
      type: undefined,
      message: "Failed for donor@example.com",
      request: {
        url: "https://example.org/api/decode?order-token=abc",
        query_string: "order-token=abc",
        cookies: { session: "x" },
        headers: { authorization: "Bearer x" },
        data: { email: "donor@example.com" },
      },
      user: { email: "donor@example.com" },
      exception: {
        values: [{ type: "Error", value: "No donor 49001010000" }],
      },
    };
    expect(scrubEvent(event)).toEqual({
      type: undefined,
      message: "Failed for [email]",
      request: { url: "https://example.org/api/decode" },
      exception: { values: [{ type: "Error", value: "No donor [id code]" }] },
    });
  });
});

describe("an error as Strapi's logger writes it", () => {
  it("becomes the error again, with its stack", () => {
    const error = loggedError(
      "boom\nTypeError: boom\n    at run (/app/dist/x.js:9:29)\n    at next (/app/dist/y.js:1:2)",
    );
    expect(error?.name).toBe("TypeError");
    expect(error?.message).toBe("boom");
    expect(error?.stack).toBe(
      "TypeError: boom\n    at run (/app/dist/x.js:9:29)\n    at next (/app/dist/y.js:1:2)",
    );
  });

  it("is a message without a stack", () => {
    expect(loggedError("Donation 5's email wasn't sent")).toBeNull();
  });
});
