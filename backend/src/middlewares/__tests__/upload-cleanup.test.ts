import { existsSync } from "node:fs";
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
import uploadCleanup, { sweep } from "../upload-cleanup";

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
const strapi = {
  plugin: () => undefined,
  log: { error: () => {} },
} as unknown as Core.Strapi;

/** A middleware's options in config/middlewares.js. */
function configOf(name: string) {
  const entry = middlewares({ env: (_name, fallback) => fallback }).find(
    (middleware) => isRecord(middleware) && middleware.name === name,
  );
  if (!isRecord(entry) || !isRecord(entry.config)) {
    throw new Error(`${name} has no options`);
  }
  return entry.config;
}

/** strapi::body's options, uploading to `folder`. */
function bodyOptions(folder: string) {
  const options = configOf("strapi::body");
  if (!isRecord(options.formidable)) {
    throw new Error("strapi::body has no formidable options");
  }
  return {
    ...options,
    formidable: { ...options.formidable, uploadDir: folder },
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
async function send(
  contentType: string,
  payload: string,
  handler: Handler,
  waitFor = 3000,
) {
  const app = new KoaApp();
  // Koa would print the errors the tests throw on purpose.
  app.silent = true;
  app.use(body(bodyOptions(dir), { strapi }));
  app.use(uploadCleanup({ folder: dir }, { strapi }));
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
    signal: AbortSignal.timeout(waitFor),
  });
  return response.status;
}

const BOUNDARY = "b0undary";
const MULTIPART = `multipart/form-data; boundary=${BOUNDARY}`;

/** A file sent as `name`, a part of a multipart body. */
function part(name: string, content = "x".repeat(100), boundary = BOUNDARY) {
  return [
    `--${boundary}`,
    `Content-Disposition: form-data; name="${name}"; filename="statement.csv"`,
    "Content-Type: text/csv",
    "",
    content,
    "",
  ].join("\r\n");
}

/** A multipart body with a file sent as each of `fields`. */
function multipart(fields: string[], boundary = BOUNDARY) {
  return `${fields.map((name) => part(name, undefined, boundary)).join("")}--${boundary}--\r\n`;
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
  it("is given the folder uploads are written to", () => {
    const options = configOf("strapi::body");
    expect(isRecord(options.formidable) && options.formidable.uploadDir).toBe(
      configOf("global::upload-cleanup").folder,
    );
  });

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

  it("refuses more than 5 MB of files in a request", async () => {
    let reached = false;
    const status = await send(
      MULTIPART,
      `${part("file", "x".repeat(3 * 1024 * 1024))}${part("x", "x".repeat(3 * 1024 * 1024))}--${BOUNDARY}--\r\n`,
      async (ctx) => {
        reached = true;
        ctx.body = "ok";
      },
    );
    expect(status).not.toBe(200);
    expect(reached).toBe(false);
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

  describe("clearing the folder", () => {
    // The parser stops without a word at a header it can't read: the
    // request is never answered, and the file before it stays.
    it("deletes what a request left behind once nobody has written to it for a while", async () => {
      const halted = `${part("file")}--${BOUNDARY}\r\nContent Disposition: x\r\n\r\n`;
      await expect(
        send(MULTIPART, halted, async () => {}, 500),
      ).rejects.toThrow();
      expect(await readdir(dir)).toHaveLength(1);

      await sweep(dir);
      expect(await readdir(dir)).toHaveLength(1);

      await sweep(dir, Date.now() + 16 * 60_000);
      expect(await readdir(dir)).toEqual([]);
    });

    it("makes the folder again if it's gone", async () => {
      await rm(dir, { recursive: true });
      await sweep(dir);
      expect(existsSync(dir)).toBe(true);
    });
  });
});
