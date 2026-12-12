import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import type { Breadcrumb, ErrorEvent } from "@sentry/node";
import {
  redact,
  safeText,
  scrubBreadcrumb,
  scrubEvent,
} from "../error-scrubbing";

const repository = path.resolve(__dirname, "../../../..");

describe("what a message may say", () => {
  it("leaves out addresses, ID codes, IBANs and tokens", () => {
    expect(
      redact(
        "For donor@example.com (49001010000), EE382200221020145685, token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
      ),
    ).toBe("For [email] ([id code]), [iban], token [token]");
  });

  it("knows addresses with Estonian letters, encoded ones and lowercase IBANs", () => {
    expect(redact("mänd@näide.ee jüri.tamm@example.ee")).toBe(
      "[email] [email]",
    );
    expect(redact("filters[email][$eq]=jaan%40example.ee")).toBe(
      "filters[email][$eq]=[email]",
    );
    expect(redact("ee382200221020145685")).toBe("[iban]");
    expect(redact("EE38 2200 2210 2014 5685")).toBe("[iban]");
    expect(redact("o'brien@example.com")).toBe("[email]");
    expect(redact("isikukood49001010000 id_49001010000")).toBe(
      "isikukood[id code] id_[id code]",
    );
  });

  it("leaves out an address's query string and fragment", () => {
    // With what follows on its line: a value can have spaces in it
    expect(redact("GET /aitah?order-token=abc&x=1 failed")).toBe("GET /aitah");
    expect(redact("https://example.org/kingi#gift=abc.def")).toBe(
      "https://example.org/kingi",
    );
    expect(redact("/api/donors?filters[email][$eq]=x")).toBe("/api/donors");
    expect(redact("aitah?order-token=xyz&name=Jaan")).toBe("aitah");
    expect(redact("/aitah?name=Jaan Tamm&x=1")).toBe("/aitah");
  });

  it("is only its first line, without a failed query's values", () => {
    expect(
      safeText(
        "Failed query: insert into donors (first_name) values ($1)\nparams: Jaan,Tamm",
      ),
    ).toBe("Failed query: insert into donors (first_name) values ($1)");
    expect(safeText("Failed query: select 1 params: Jaan,Tamm")).toBe(
      "Failed query: select 1",
    );
  });

  it("is the first line with anything on it", () => {
    expect(safeText("\n❌ WARNING: Cannot connect\nmore")).toBe(
      "❌ WARNING: Cannot connect",
    );
  });

  it("is without a query's quoted values", () => {
    expect(
      safeText(
        `insert into "contact_submissions" ("name","message") values ('Jaan Tamm', 'Palun helistage') - Connection terminated unexpectedly`,
      ),
    ).toBe(
      `insert into "contact_submissions" ("name","message") values ('…', '…') - Connection terminated unexpectedly`,
    );
  });

  it("leaves ordinary words alone", () => {
    expect(safeText("Expected id12 from user input")).toBe(
      "Expected id12 from user input",
    );
  });

  it("keeps the rest as it is", () => {
    expect(safeText("TypeError: x is not a function (line 12)")).toBe(
      "TypeError: x is not a function (line 12)",
    );
  });
});

describe("an event as it's sent", () => {
  const event = (): ErrorEvent => ({
    type: undefined,
    message: "Failed for donor@example.com\nparams: Jaan,Tamm",
    request: {
      url: "https://example.org/api/decode?order-token=abc",
      query_string: "order-token=abc",
      cookies: { session: "x" },
      headers: { authorization: "Bearer x" },
      data: { email: "donor@example.com" },
    },
    user: { email: "donor@example.com" },
    extra: { donor: "Jaan Tamm" },
    exception: {
      values: [
        {
          type: "Error",
          value: "Donation 812 for Jaan: no donor 49001010000\nparams: Jaan",
          stacktrace: {
            frames: [
              {
                filename:
                  "/app/node_modules/.pnpm/@strapi+core@5.62.0_a@1.0.0/x.js",
                context_line: "const u = a ? b : 2; this.#x = 3;",
              },
            ],
          },
        },
      ],
    },
  });

  it("has no request body, cookies, headers or query, no user and no extra data", () => {
    const sent = scrubEvent(event());
    expect(sent.request).toEqual({ url: "https://example.org/api/decode" });
    expect(sent.user).toBeUndefined();
    expect(sent.extra).toBeUndefined();
    expect(sent.message).toBe("Failed for [email]");
  });

  it("says what failed in its first line only, and leaves the stack alone", () => {
    const value = scrubEvent(event()).exception?.values?.[0];
    expect(value?.value).toBe("Donation 812 for Jaan: no donor [id code]");
    expect(value?.stacktrace).toEqual(
      event().exception?.values?.[0]?.stacktrace,
    );
  });

  it("keeps no page address's query in its frames", () => {
    const sent = scrubEvent({
      exception: {
        values: [
          {
            type: "Error",
            value: "x",
            stacktrace: {
              frames: [
                {
                  filename: "https://example.org/aitah?order-token=abc",
                  abs_path: "https://example.org/aitah?order-token=abc#x",
                },
              ],
            },
          },
        ],
      },
    });
    expect(sent.exception?.values?.[0]?.stacktrace?.frames).toEqual([
      {
        filename: "https://example.org/aitah",
        abs_path: "https://example.org/aitah",
      },
    ]);
  });

  it("with a stack, is grouped by the SDK's rules", () => {
    expect(scrubEvent(event()).fingerprint).toBeUndefined();
  });

  it("as a message, is grouped without its numbers and ids", () => {
    expect(
      scrubEvent({
        message:
          "Gift 812's email wasn't sent (3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f, 0a1b2c3d4e5f6a7b)",
      }).fingerprint,
    ).toEqual(["Gift <id>'s email wasn't sent (<id>, <id>)"]);
  });

  it("keeps no logged lines, even ones added past beforeBreadcrumb", () => {
    const sent = scrubEvent({
      message: "x",
      breadcrumbs: [
        { category: "console", message: "Donor Jaan Tamm" },
        { category: "fetch", data: { url: "/api/decode?order-token=abc" } },
      ],
    });
    expect(sent.breadcrumbs).toEqual([
      { category: "fetch", data: { url: "/api/decode" } },
    ]);
  });
});

describe("a breadcrumb as it's sent", () => {
  it("is none for a logged line", () => {
    expect(
      scrubBreadcrumb({ category: "console", message: "Donor Jaan Tamm" }),
    ).toBeNull();
  });

  it("keeps a request's method, status and address, and leaves the original alone", () => {
    const data = {
      method: "GET",
      status_code: 500,
      url: "https://example.org/api/decode?order-token=abc",
      body: { email: "donor@example.com" },
    };
    const breadcrumb: Breadcrumb = { category: "fetch", data };
    expect(scrubBreadcrumb(breadcrumb)?.data).toEqual({
      method: "GET",
      status_code: 500,
      url: "https://example.org/api/decode",
    });
    expect(data.url).toBe("https://example.org/api/decode?order-token=abc");
  });
});

describe("the scrubbing", () => {
  it("is the same in the backend, the site and the admin panel", () => {
    const own = readFileSync(path.join(__dirname, "../error-scrubbing.ts"));
    for (const copy of [
      "frontend/src/utils/error-scrubbing.ts",
      "admin/lib/error-scrubbing.ts",
    ]) {
      expect(readFileSync(path.join(repository, copy)).equals(own), copy).toBe(
        true,
      );
    }
  });
});
