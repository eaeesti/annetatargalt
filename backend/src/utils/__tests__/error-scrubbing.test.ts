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

  it("is grouped by its type and the place in our source it happened", () => {
    expect(scrubEvent(failedQuery()).fingerprint).toEqual([
      "DrizzleQueryError",
      "db/repositories/donors.repository.js:create",
    ]);
  });

  it("without our source in its frames, is grouped by its route or page, without ids", () => {
    expect(
      scrubEvent({
        transaction:
          "GET /content-manager/collection-types/api::organization.organization/m3x9t2kqa8bz4wy7c1d5e6fg",
        exception: { values: [{ type: "TypeError" }] },
      }).fingerprint,
    ).toEqual([
      "TypeError",
      "GET /content-manager/collection-types/api::organization.organization/<n>",
    ]);
    expect(
      scrubEvent({
        transaction: "GET /api/gift/812",
        exception: { values: [{ type: "TypeError" }] },
      }).fingerprint,
    ).toEqual(["TypeError", "GET /api/gift/<n>"]);
  });

  it("from a browser, is grouped by its page, whatever the build named its files", () => {
    const on = (filename: string) =>
      scrubEvent({
        request: { url: "https://example.org/kingi?x=1" },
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
      on("https://example.org/_next/static/chunks/06f7jcc3tl5vz.js"),
    ).toEqual(["TypeError", "/kingi"]);
    expect(
      on("https://example.org/_next/static/chunks/1le8ka2bt0-u7.js"),
    ).toEqual(["TypeError", "/kingi"]);
  });

  it("without a route or page, is grouped by the file below src/ and the function", () => {
    const at = (filename: string) =>
      scrubEvent({
        exception: {
          values: [
            {
              type: "TypeError",
              stacktrace: { frames: [{ filename, function: "export" }] },
            },
          ],
        },
      }).fingerprint;
    expect(
      at("/app/dist/src/plugins/donations/server/controllers/donation.js"),
    ).toEqual([
      "TypeError",
      "plugins/donations/server/controllers/donation.js:export",
    ]);
    expect(
      at("/app/dist/src/plugins/donations/server/services/donation.js"),
    ).not.toEqual(
      at("/app/dist/src/plugins/donations/server/controllers/donation.js"),
    );
  });

  it("as a logged message, is a fixed label, grouped by where it was logged, past the reporting's own frames, whatever its route", () => {
    const sent = scrubEvent({
      transaction: "POST /api/confirm",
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
    expect(sent.fingerprint).toEqual([
      LOGGED_MESSAGE,
      "api/contact/contact.js:send",
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/Jaan|abc/);
  });

  it("keeps only the fields chosen, whatever else is on it", () => {
    const event = {
      ...failedQuery(),
      contexts: { node_system_error: { syscall: "open", path: "/x/Jaan" } },
      tags: { donor: "Jaan" },
      server_name: "box",
      modules: { x: "1" },
    };
    const value = event.exception?.values?.[0];
    if (value) {
      Object.assign(value, {
        mechanism: { type: "x", handled: true, data: { donor: "Jaan" } },
      });
    }
    const sent = scrubEvent(event);
    expect(Object.keys(sent).sort()).toEqual(
      ["exception", "fingerprint", "message", "request", "type"].sort(),
    );
    expect(JSON.stringify(sent)).not.toMatch(/Jaan/);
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
