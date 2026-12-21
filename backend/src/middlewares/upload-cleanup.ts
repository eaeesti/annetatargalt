import { mkdirSync } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Core } from "@strapi/strapi";
import { isRecord } from "../utils/narrow";

/**
 * How long a file goes unwritten before it's taken as left behind. Far
 * longer than any request takes: one still sending its file keeps writing it.
 */
const LEFT_AFTER = 15 * 60_000;
/** How often the uploads' folder is cleared of those. */
const SWEEP_EVERY = 5 * 60_000;

/**
 * Deletes the files in `folder` that nobody has written to for LEFT_AFTER.
 * Makes the folder again if it's gone, as a cleaner of /tmp may delete it.
 */
export async function sweep(folder: string, now = Date.now()): Promise<void> {
  await mkdir(folder, { recursive: true });
  const names = await readdir(folder);
  await Promise.allSettled(
    names.map(async (name) => {
      const file = join(folder, name);
      const { mtimeMs } = await stat(file);
      if (now - mtimeMs > LEFT_AFTER) await rm(file, { force: true });
    }),
  );
}

/**
 * Deletes every file a request uploaded, whatever its form field. Strapi's
 * body parser takes multipart uploads on every path, before routing and
 * before anyone signs in, and writes their files to a folder (`folder`, the
 * one strapi::body's options in config/middlewares.js give it), but deletes
 * only those sent as `files`. The rest, the statement import's `file` or
 * anything anyone sent anywhere, stayed until a restart, and enough of them,
 * from anyone, filled /tmp.
 *
 * Comes right after strapi::body, and deletes a request's files once it has
 * been answered, so its handler is done with them first. A request whose
 * body couldn't be read never gets here, though: the parser stops without a
 * word on some malformed bodies, or fails as a file is being made and the
 * file is made after all. So every few minutes the folder is also cleared of
 * the files those leave behind.
 */
const uploadCleanup: Core.MiddlewareFactory = (config: unknown, { strapi }) => {
  const folder = isRecord(config) ? config.folder : undefined;
  if (typeof folder !== "string") {
    throw new Error("global::upload-cleanup needs the uploads' folder");
  }
  mkdirSync(folder, { recursive: true });
  setInterval(() => {
    sweep(folder).catch((error: unknown) => {
      strapi.log.error(
        `The uploads' folder couldn't be cleared: ${String(error)}`,
      );
    });
  }, SWEEP_EVERY).unref();

  return async (ctx, next) => {
    try {
      await next();
    } finally {
      const files = Object.values(ctx.request.files ?? {}).flat();
      await Promise.allSettled(
        files.map((file) => rm(file.filepath, { force: true })),
      );
    }
  };
};

export default uploadCleanup;
