import { rm } from "node:fs/promises";
import type { Core } from "@strapi/strapi";

/**
 * Deletes every file a request uploaded once it has been answered, whatever
 * its form field. Strapi's body parser takes multipart uploads on every path,
 * before routing and before anyone signs in, and writes their files to /tmp,
 * but deletes only those sent as `files`. The rest, the statement import's
 * `file` or anything anyone sent anywhere, stayed until a restart, and
 * enough of them, from anyone, filled /tmp. Comes right after strapi::body,
 * so the request's handler is done with its files first. The files this
 * wouldn't reach, strapi::body's options in config/middlewares.js keep from
 * being written.
 */
const uploadCleanup: Core.MiddlewareFactory = () => async (ctx, next) => {
  try {
    await next();
  } finally {
    const files = Object.values(ctx.request.files ?? {}).flat();
    await Promise.allSettled(
      files.map((file) => rm(file.filepath, { force: true })),
    );
  }
};

export default uploadCleanup;
