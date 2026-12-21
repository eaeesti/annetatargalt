import type { Core } from "@strapi/strapi";
import type { Context } from "koa";
import { isRecord } from "./utils/narrow";

/*
 * Strapi's own tables and services, typed. Strapi types its query engine and
 * its services loosely, so this is the one place the backend says what their
 * rows and methods look like, instead of a cast at every call. Our own
 * content types go through `strapi.documents`, which the generated types
 * cover, and our own database through Drizzle.
 */

type QueryUid = Parameters<Core.Strapi["db"]["query"]>[0];
type Query = ReturnType<Core.Strapi["db"]["query"]>;

/** Strapi's query engine for one table, with rows of the type the caller names. */
export function strapiTable<Row>(strapi: Core.Strapi, uid: QueryUid) {
  const query = strapi.db.query(uid);
  return {
    findOne: (params: Parameters<Query["findOne"]>[0]): Promise<Row | null> =>
      query.findOne(params),
    findMany: (params: Parameters<Query["findMany"]>[0]): Promise<Row[]> =>
      query.findMany(params),
    create: (params: Parameters<Query["create"]>[0]): Promise<Row> =>
      query.create(params),
    update: (params: Parameters<Query["update"]>[0]): Promise<Row | null> =>
      query.update(params),
  };
}

/** A date Strapi's query engine read, or null when there's none. */
function dateOf(value: unknown): Date | null {
  if (!(value instanceof Date) && typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * A campaign section's start and end, when it has both and is on a published
 * page. Null for any other section, as one only a draft has: its campaign
 * isn't public yet.
 */
export async function publishedCampaignDates(
  strapi: Core.Strapi,
  sectionId: number,
): Promise<{ startDate: Date; endDate: Date } | null> {
  // A page's sections are linked in pages_cmps, which has no model.
  const onPublishedPage: unknown = await strapi.db
    .connection("pages_cmps as pc")
    .join("pages as p", "p.id", "pc.entity_id")
    .where({
      "pc.cmp_id": sectionId,
      "pc.component_type": "sections.campaign-section",
    })
    .whereNotNull("p.published_at")
    .first("pc.id");
  if (!onPublishedPage) return null;

  // The dates through the query engine, which reads them as Strapi wrote them.
  const section = await strapiTable<{ startDate?: unknown; endDate?: unknown }>(
    strapi,
    "sections.campaign-section",
  ).findOne({ where: { id: sectionId }, select: ["startDate", "endDate"] });
  const startDate = dateOf(section?.startDate);
  const endDate = dateOf(section?.endDate);
  return startDate && endDate ? { startDate, endDate } : null;
}

/** The i18n plugin's languages. */
export function i18nLocales(strapi: Core.Strapi) {
  const service = strapi.plugin("i18n").service("locales");
  return {
    find: (): Promise<{ code: string }[]> => service.find(),
    create: (locale: { code: string; name: string }): Promise<unknown> =>
      service.create(locale),
    getDefaultLocale: (): Promise<string | null> => service.getDefaultLocale(),
    setDefaultLocale: (params: { code: string }): Promise<unknown> =>
      service.setDefaultLocale(params),
  };
}

/** Whether the i18n plugin treats a content type as translatable. */
export function isLocalizedContentType(
  strapi: Core.Strapi,
  contentType: unknown,
): boolean {
  return strapi
    .plugin("i18n")
    .service("content-types")
    .isLocalizedContentType(contentType);
}

/** The admin's API tokens. */
export function apiTokens(strapi: Core.Strapi) {
  const service = strapi.service("admin::api-token");
  return {
    create: (data: Record<string, unknown>): Promise<{ accessKey: string }> =>
      service.create(data),
    update: (id: number, data: Record<string, unknown>): Promise<unknown> =>
      service.update(id, data),
  };
}

/**
 * Who an email is from, with the name inboxes show: the email plugin's
 * nodemailer quotes and encodes the name as it needs. An email without one is
 * from the email plugin's default sender.
 */
export type EmailSender = { name: string; address: string };

export type EmailRecipient = {
  to: string | null;
  from?: EmailSender;
  replyTo?: string | null;
  headers?: Record<string, string>;
};
export type EmailTemplate = {
  subject?: string | null;
  text?: string | null;
  html?: string | null;
};

/** An email as the email plugin sends it, without a template. */
export interface MailMessage {
  to: string;
  from?: EmailSender;
  replyTo?: string | null;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}

/** An email written in the email config, its fields filled in. */
export type FilledEmail = EmailRecipient & {
  subject: string;
  text?: string;
  html?: string;
};

/**
 * The email plugin, with the methods the backend's emails use. Not its
 * sendTemplatedEmail: that's lodash's template, which runs <% %> in a text
 * as JavaScript (see format).
 */
export function emailService(strapi: Core.Strapi) {
  const service = strapi.plugin("email").service("email");
  return {
    send: (options: MailMessage | FilledEmail): Promise<void> =>
      service.send(options),
  };
}

/** A users-permissions session token for the user with this id. */
export function issueUserJwt(strapi: Core.Strapi, id: number): Promise<string> {
  return strapi.plugin("users-permissions").service("jwt").issue({ id });
}

/**
 * The user a request's users-permissions token is for, when it has one that
 * this backend signed and that hasn't expired; null otherwise. Whether the
 * user may do anything is for the route to decide.
 */
export async function tokenUserId(
  strapi: Core.Strapi,
  ctx: Context,
): Promise<number | null> {
  try {
    const payload: unknown = await strapi
      .plugin("users-permissions")
      .service("jwt")
      .getToken(ctx);
    return isRecord(payload) && typeof payload.id === "number"
      ? payload.id
      : null;
  } catch {
    return null;
  }
}

/** A file for the upload service, as koa's body parser leaves one on disk. */
interface FileOnDisk {
  filepath: string;
  originalFilename: string;
  mimetype: string;
  /** The type found from the file's own bytes, which the service prefers. */
  detectedMimeType: string;
  size: number;
}

/**
 * The media library's upload service: stores a file with the upload
 * provider, Cloudinary, after checking that a picture is a valid one.
 */
export function mediaLibrary(strapi: Core.Strapi) {
  const service = strapi.plugin("upload").service("upload");
  return {
    upload: (
      file: FileOnDisk,
      fileInfo: { name: string; alternativeText: string },
    ): Promise<{ id: number; url: string }[]> =>
      service.upload({ data: { fileInfo }, files: file }),
  };
}
