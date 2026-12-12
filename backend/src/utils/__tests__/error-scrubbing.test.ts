import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import type { Breadcrumb, ErrorEvent } from "@sentry/node";
import {
  LOGGED_MESSAGE,
  scrubBreadcrumb,
  scrubEvent,
} from "../error-scrubbing";

const repository = path.resolve(__dirname, "../../../..");

/** A failed query, as Drizzle and Postgres would report one */
const failedQuery = (): ErrorEvent => ({
  type: undefined,
  message: "Failed for Jaan Tamm",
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
        type: "DrizzleQueryError",
        value:
          "Failed query: insert into donors values ($1)\nparams: Jaan,Tamm",
        stacktrace: {
          frames: [
            {
              filename: "/app/node_modules/drizzle-orm/session.js",
              function: "execute",
              in_app: false,
            },
            {
              filename: "/app/dist/src/db/repositories/donors.repository.js",
              function: "create",
              in_app: true,
              context_line: "const [row] = await db.insert(donors)",
            },
            {
              filename: "https://example.org/aitah?order-token=abc",
              abs_path: "https://example.org/aitah?order-token=abc#x",
              in_app: false,
            },
          ],
        },
      },
    ],
  },
});

describe("an event as it's sent", () => {
  it("has no message, no request body, cookies, headers or query, no user and no extra data", () => {
    const sent = scrubEvent(failedQuery());
    expect(sent.request).toEqual({ url: "https://example.org/api/decode" });
    expect(sent.user).toBeUndefined();
    expect(sent.extra).toBeUndefined();
    expect(JSON.stringify(sent)).not.toMatch(/Jaan|Tamm|donor@|abc/);
  });

  it("says what went wrong by its type and its stack, not its message", () => {
    const value = scrubEvent(failedQuery()).exception?.values?.[0];
    expect(value?.type).toBe("DrizzleQueryError");
    expect(value?.value).toBeUndefined();
    expect(value?.stacktrace?.frames?.[1]).toEqual(
      failedQuery().exception?.values?.[0]?.stacktrace?.frames?.[1],
    );
  });

  it("keeps no page address's query in its frames", () => {
    expect(
      scrubEvent(failedQuery()).exception?.values?.[0]?.stacktrace?.frames?.[2],
    ).toEqual({
      filename: "https://example.org/aitah",
      abs_path: "https://example.org/aitah",
      in_app: false,
    });
  });

  it("is grouped by its type and where in our code it happened", () => {
    expect(scrubEvent(failedQuery()).fingerprint).toEqual([
      "DrizzleQueryError",
      "donors.repository.js:create",
    ]);
  });

  it("is grouped the same after a deploy renames the build's files", () => {
    const at = (filename: string) =>
      scrubEvent({
        exception: {
          values: [
            {
              type: "TypeError",
              stacktrace: { frames: [{ filename, function: "e" }] },
            },
          ],
        },
      }).fingerprint;
    expect(
      at("https://example.org/_next/static/chunks/page-3xk8ehac.js"),
    ).toEqual(at("https://example.org/_next/static/chunks/page-9q2zw1ab.js"));
  });

  it("as a logged message, is a fixed label, grouped by where it was logged, past the reporting's own frames", () => {
    const sent = scrubEvent({
      message: "?order-token=abc for Jaan Tamm",
      exception: {
        values: [
          {
            value: "?order-token=abc for Jaan Tamm",
            stacktrace: {
              frames: [
                {
                  filename: "/app/dist/src/api/contact/contact.js",
                  function: "send",
                },
                {
                  filename: "/app/dist/src/utils/error-reporting.js",
                  function: "report",
                },
              ],
            },
          },
        ],
      },
    });
    expect(sent.message).toBe(LOGGED_MESSAGE);
    expect(sent.fingerprint).toEqual([LOGGED_MESSAGE, "contact.js:send"]);
    expect(JSON.stringify(sent)).not.toMatch(/Jaan|abc/);
  });

  it("keeps no logged lines, even ones added past beforeBreadcrumb", () => {
    const sent = scrubEvent({
      message: "x",
      breadcrumbs: [
        { category: "console", message: "Donor Jaan Tamm" },
        {
          category: "fetch",
          message: "Jaan",
          data: { url: "/api/decode?order-token=abc" },
        },
      ],
    });
    expect(sent.breadcrumbs).toEqual([
      { category: "fetch", message: undefined, data: { url: "/api/decode" } },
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
    const breadcrumb: Breadcrumb = { category: "fetch", message: "x", data };
    const sent = scrubBreadcrumb(breadcrumb);
    expect(sent?.message).toBeUndefined();
    expect(sent?.data).toEqual({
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
