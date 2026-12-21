import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Core } from "@strapi/strapi";
import uploadCleanup from "../upload-cleanup";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "upload-cleanup-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function uploaded(name: string) {
  const filepath = join(dir, name);
  await writeFile(filepath, "x");
  return { filepath };
}

async function answer(
  files: Record<string, { filepath: string } | { filepath: string }[]> | null,
  handler: () => Promise<void>,
) {
  const ctx = { request: files ? { files } : {} };
  // oxlint-disable-next-line typescript/consistent-type-assertions
  const strapi = {} as unknown as Core.Strapi;
  await uploadCleanup({}, { strapi })(
    // oxlint-disable-next-line typescript/consistent-type-assertions
    ctx as unknown as Parameters<ReturnType<Core.MiddlewareFactory>>[0],
    handler,
  );
}

describe("upload cleanup", () => {
  it("deletes every uploaded file once the request is answered, whatever its field", async () => {
    const statement = await uploaded("statement");
    const images = [await uploaded("a"), await uploaded("b")];
    const other = await uploaded("other");
    const seenByHandler: boolean[] = [];

    await answer({ file: statement, files: images, x: other }, async () => {
      seenByHandler.push(
        ...[statement, ...images, other].map((f) => existsSync(f.filepath)),
      );
    });

    expect(seenByHandler).toEqual([true, true, true, true]);
    for (const file of [statement, ...images, other]) {
      expect(existsSync(file.filepath)).toBe(false);
    }
  });

  it("deletes them when the request fails too", async () => {
    const file = await uploaded("file");
    await expect(
      answer({ x: file }, async () => {
        throw new Error("Not found");
      }),
    ).rejects.toThrow("Not found");
    expect(existsSync(file.filepath)).toBe(false);
  });

  it("minds neither a request without files nor a file already gone", async () => {
    await answer(null, async () => {});
    await answer({ x: { filepath: join(dir, "gone") } }, async () => {});
  });
});
