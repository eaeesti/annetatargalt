import { mkdtemp, readdir, rm, unlink } from "node:fs/promises";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type Koa from "koa";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Core } from "@strapi/strapi";
import middlewares from "../../../config/middlewares.js";
import { isRecord } from "../../utils/narrow";
import uploadCleanup from "../upload-cleanup";

// Strapi's own body parser, and the Koa it runs in, loaded from where Strapi
// loads them, so that requests here are parsed as they are in production.
const strapiCore = createRequire(
  createRequire(import.meta.url).resolve("@strapi/strapi"),
).resolve("@strapi/core");
const fromCore = createRequire(strapiCore);
const KoaApp: typeof Koa = fromCore("koa");
const { body }: { body: Core.MiddlewareFactory } = fromCore(
  join(dirname(strapiCore), "middlewares/body.js"),
);

// strapi::body only asks whether the GraphQL plugin is there.
// oxlint-disable-next-line typescript/consistent-type-assertions
const strapi = { plugin: () => undefined } as unknown as Core.Strapi;

/** strapi::body's options in config/middlewares.js, uploading to `uploadDir`. */
function bodyOptions(uploadDir: string) {
  const entry = middlewares({ env: (_name, fallback) => fallback }).find(
    (middleware) => isRecord(middleware) && middleware.name === "strapi::body",
  );
  if (
    !isRecord(entry) ||
    !isRecord(entry.config) ||
    !isRecord(entry.config.formidable)
  ) {
    throw new Error("strapi::body has no formidable options");
  }
  return {
    ...entry.config,
    formidable: { ...entry.config.formidable, uploadDir },
  };
}

let dir = "";
const servers: Server[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "upload-cleanup-"));
});
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await rm(dir, { recursive: true, force: true });
});

type Handler = ReturnType<Core.MiddlewareFactory>;

/**
 * Answers one request as Strapi would, with strapi::body, then
 * global::upload-cleanup, then `handler`. Returns its status.
 */
async function send(contentType: string, payload: string, handler: Handler) {
  const app = new KoaApp();
  // Koa would print the errors the tests throw on purpose.
  app.silent = true;
  app.use(body(bodyOptions(dir), { strapi }));
  app.use(uploadCleanup({}, { strapi }));
  app.use(handler);
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const response = await fetch(`http://127.0.0.1:${address.port}/api/any`, {
    method: "POST",
    headers: { "content-type": contentType },
    body: payload,
    // A request left unanswered fails here, not at the test's time limit.
    signal: AbortSignal.timeout(3000),
  });
  return response.status;
}

const BOUNDARY = "b0undary";
const MULTIPART = `multipart/form-data; boundary=${BOUNDARY}`;

/** A multipart body with a file sent as each of `fields`. */
function multipart(fields: string[], boundary = BOUNDARY) {
  return [
    ...fields.flatMap((name) => [
      `--${boundary}`,
      `Content-Disposition: form-data; name="${name}"; filename="statement.csv"`,
      "Content-Type: text/csv",
      "",
      "x".repeat(100),
    ]),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

/**
 * Sends `payload` to a handler that answers it. Returns the status and the
 * files there were while the handler ran.
 */
async function upload(payload: string, contentType = MULTIPART) {
  let written: string[] = [];
  const status = await send(contentType, payload, async (ctx) => {
    written = await readdir(dir);
    ctx.body = "ok";
  });
  return { status, written };
}

describe("upload cleanup", () => {
  it("deletes every uploaded file once the request is answered, whatever its field", async () => {
    const { status, written } = await upload(
      multipart(["file", "files", "files", "x"]),
    );
    expect(status).toBe(200);
    expect(written).toHaveLength(4);
    expect(await readdir(dir)).toEqual([]);
  });

  it("deletes them when the request fails too", async () => {
    let written: string[] = [];
    const status = await send(MULTIPART, multipart(["file"]), async () => {
      written = await readdir(dir);
      throw new Error("Not found");
    });
    expect(status).toBe(500);
    expect(written).toHaveLength(1);
    expect(await readdir(dir)).toEqual([]);
  });

  // It would set the list's prototype instead of being listed.
  it('never writes a file sent as "__proto__"', async () => {
    const { status, written } = await upload(multipart(["__proto__", "file"]));
    expect(status).toBe(200);
    expect(written).toHaveLength(1);
    expect(await readdir(dir)).toEqual([]);
  });

  it('answers a multipart request whose type also says "octet-stream", and deletes its files', async () => {
    for (const [contentType, boundary] of [
      ["multipart/form-data; boundary=octet-stream", "octet-stream"],
      [`${MULTIPART}; x=octet-stream`, BOUNDARY],
    ]) {
      const { status, written } = await upload(
        multipart(["file"], boundary),
        contentType,
      );
      expect(status).toBe(200);
      expect(written).toHaveLength(1);
      expect(await readdir(dir)).toEqual([]);
    }
  });

  it("minds neither a request without files nor a file already gone", async () => {
    expect(await upload("{}", "application/json")).toEqual({
      status: 200,
      written: [],
    });
    const status = await send(MULTIPART, multipart(["file"]), async (ctx) => {
      for (const name of await readdir(dir)) await unlink(join(dir, name));
      ctx.body = "ok";
    });
    expect(status).toBe(200);
  });
});
