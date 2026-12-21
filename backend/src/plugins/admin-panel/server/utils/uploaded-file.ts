import type { Context } from "koa";

/**
 * The one file sent as the `files` form field, or null when there isn't
 * exactly one. Its temporary copy is deleted once the request is done
 * (src/middlewares/upload-cleanup.ts).
 */
export function uploadedFile(
  ctx: Context,
): { path: string; name: string | null; size: number } | null {
  const entry = ctx.request.files?.files;
  if (Array.isArray(entry) && entry.length !== 1) return null;
  const file = Array.isArray(entry) ? entry[0] : entry;
  if (!file?.filepath) return null;
  return {
    path: file.filepath,
    name: file.originalFilename ?? null,
    size: file.size,
  };
}
