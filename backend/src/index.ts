import type { Core } from "@strapi/strapi";
import { pool } from "./db/client";
import { BRIDGEABLE_ADMIN_ROLE_CODES } from "./utils/admin-roles";
import { migrateImageFields, requireImageDescriptions } from "./image-fields";
import { stopGifts } from "./plugins/donations/server/bootstrap";
import { guardOrganizationDeletes } from "./api/organization/delete-guard";
import {
  requireSplitOrganizationsKept,
  requireUsableGiftSplit,
} from "./api/global/gift-split-guard";
import {
  apiTokens,
  i18nLocales,
  isLocalizedContentType,
  strapiTable,
} from "./strapi-internals";
import { isRecord } from "./utils/narrow";
import { describeError } from "./utils/describe-error";
import {
  flushErrorReports,
  startErrorReporting,
} from "./utils/error-reporting";
import { configuredNetworks, parseNetworks } from "./utils/rate-limiter";
import { stopSending } from "./plugins/admin-panel/server/services/email-campaign";
import fs from "fs";
import path from "path";

// Error reporting starts as Strapi loads this file, which it does before the
// plugins register: what goes wrong while they do is reported too, though not
// a failure that stops Strapi starting (utils/error-reporting).
const errorReporting = startErrorReporting(strapi);

/**
 * An error named for what failed, with what's to be said about it: its
 * report, which keeps none of the text, has a title of its own and is an
 * issue of its own, with its own alert.
 */
function namedError(name: string, message: string, cause?: unknown) {
  const error = new Error(message);
  error.name = name;
  // Its cause, as the SDK reports it, with its own stack
  if (cause !== undefined) Reflect.set(error, "cause", cause);
  return error;
}

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

/**
 * How long destroy() lets requests already in progress finish: twice the
 * slowest request in the production logs (2.1 s across ~50 000). It has to
 * stay well below the time the server gives a stopping process before it
 * kills it (30 s).
 */
const SHUTDOWN_DRAIN_MS = 4000;

/** Requests received and not yet answered; counted from bootstrap(). */
let inFlightRequests = 0;

// ---------------------------------------------------------------------------
// Bootstrap helpers
// ---------------------------------------------------------------------------

/**
 * Runs one bootstrap step without letting it take the whole app down. These
 * steps call Strapi's own admin/permission services (e.g. the api-token
 * service's update(), which throws on a token whose type was changed away
 * from "custom" in the Strapi UI) — none of that is awaited inside a
 * try/catch by Strapi itself, so an exception here would otherwise reject
 * bootstrap() and prevent Strapi from starting at all. A security hardening
 * step failing should degrade to "logged and skipped", never "the donation
 * platform won't boot".
 */
async function safely(
  strapi: Core.Strapi,
  name: string,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (error: unknown) {
    // Logged with its step and its stack, and reported as this step's own
    // failure
    strapi.log.error(
      namedError(
        `BootstrapStepFailed[${name}]`,
        `❌ Bootstrap step '${name}' failed, continuing startup anyway: ${describeError(error)}`,
        error,
      ),
    );
  }
}

const LOCALES = [
  { code: "et", name: "Estonian (et)" },
  { code: "en", name: "English (en)" },
];

/**
 * Makes sure both site languages exist and Estonian is the default.
 *
 * The default matters most at the moment a content type is first made
 * localized: Strapi then labels every existing entry with the default locale,
 * during startup and before this runs. This installation started out with
 * only English, as the default, so this had to ship and run once before any
 * content type was localized; otherwise all of the Estonian content would
 * have been labelled English. Never turn localization off again for a type,
 * either: Strapi deletes every non-default-locale entry when that happens.
 */
async function ensureLocales(strapi: Core.Strapi): Promise<void> {
  const locales = i18nLocales(strapi);

  const existing = new Set((await locales.find()).map((locale) => locale.code));
  for (const locale of LOCALES) {
    if (!existing.has(locale.code)) {
      await locales.create(locale);
      strapi.log.info(`✅ Created locale '${locale.code}'`);
    }
  }

  if ((await locales.getDefaultLocale()) !== "et") {
    await locales.setDefaultLocale({ code: "et" });
    strapi.log.info("✅ Set Estonian as the default locale");
  }

  // A database that got the localized content types in the same start as
  // this function (a developer pulling both changes at once) has had its
  // entries labelled English already, before this ran. English entries only
  // ever exist as translations of Estonian ones, so a localized type with
  // English entries but not a single Estonian one is exactly that case.
  for (const contentType of Object.values(strapi.contentTypes)) {
    const { uid } = contentType;
    if (
      !uid.startsWith("api::") ||
      !isLocalizedContentType(strapi, contentType)
    ) {
      continue;
    }
    const query = strapi.db.query(uid);
    if ((await query.count({ where: { locale: "et" } })) > 0) continue;
    const { count } = await query.updateMany({
      where: { locale: "en" },
      data: { locale: "et" },
    });
    if (count > 0) {
      strapi.log.warn(
        `⚠️ Relabelled ${count} ${uid} entr${count === 1 ? "y" : "ies"} from English to Estonian`,
      );
    }
  }
}

/**
 * Lets every admin role that can work on a localized content type do so in
 * every language. When a type is made localized, Strapi limits existing
 * roles' permissions on it to the default locale, so staff and translation
 * volunteers couldn't touch the English version. Whoever may edit a page in
 * Estonian may edit its translation too.
 */
async function grantAllLocales(strapi: Core.Strapi): Promise<void> {
  type Permission = {
    id: number;
    subject: string | null;
    properties: { locales?: string[] } | null;
  };

  const codes = LOCALES.map((locale) => locale.code);
  const permissions = await strapiTable<Permission>(
    strapi,
    "admin::permission",
  ).findMany({
    where: { action: { $startsWith: "plugin::content-manager.explorer." } },
  });

  const toWiden = permissions.filter((permission) => {
    const locales = permission.properties?.locales;
    // Only permissions that already carry a locale list belong to localized
    // types; adding one to any other permission would be meaningless.
    return (
      Array.isArray(locales) && codes.some((code) => !locales.includes(code))
    );
  });

  for (const permission of toWiden) {
    await strapi.db.query("admin::permission").update({
      where: { id: permission.id },
      data: { properties: { ...permission.properties, locales: codes } },
    });
  }
  if (toWiden.length > 0) {
    strapi.log.info(
      `✅ Extended ${toWiden.length} admin permission(s) to every locale`,
    );
  }
}

/**
 * Creates the "Public API Token" used by the Next.js frontend if it doesn't
 * already exist, and writes its value to frontend/.env so developers
 * don't have to do it manually. Also keeps its permissions in sync with the
 * list below on every boot — this token is meant to be read-only public
 * content access, and something manually granted through the Strapi UI
 * (e.g. contact-submission read access, added by hand at some point) would
 * otherwise never get pruned.
 */
async function bootstrapApiToken(strapi: Core.Strapi): Promise<void> {
  const TOKEN_NAME = "Public API Token";

  // Actions for read-only public frontend access
  const permissions = [
    "api::blog-author.blog-author.find",
    "api::blog-author.blog-author.findOne",
    "api::blog-post.blog-post.find",
    "api::blog-post.blog-post.findOne",
    "api::cause.cause.find",
    "api::cause.cause.findOne",
    "api::global.global.find",
    "api::organization.organization.find",
    "api::organization.organization.findOne",
    "api::page.page.find",
    "api::page.page.findOne",
    "api::special-page.special-page.find",
    "api::special-page.special-page.findOne",
  ];

  type ApiTokenRow = { id: number };
  const tokenService = apiTokens(strapi);

  const existing = await strapiTable<ApiTokenRow>(
    strapi,
    "admin::api-token",
  ).findOne({
    where: { name: TOKEN_NAME },
  });

  if (existing) {
    // update() diffs against the token's current permissions — adds
    // anything missing from the list, removes anything not in it.
    await tokenService.update(existing.id, { permissions });
    strapi.log.info("✅ Public API Token permissions synced");
    return;
  }

  const result = await tokenService.create({
    name: TOKEN_NAME,
    type: "custom",
    lifespan: null, // unlimited
    description: "Frontend public read-only access",
    permissions,
  });

  // Write/update STRAPI_API_TOKEN in frontend/.env, or the file
  // FRONTEND_ENV_FILE names: the end-to-end tests' backend has a database of
  // its own and mustn't replace the token of the one in development.
  // process.cwd() is the backend directory when Strapi runs
  //
  // Deliberately not NEXT_PUBLIC_: that prefix inlines a value into the
  // browser bundle wherever it is referenced, and this token can read every
  // contact submission. It happens to be tree-shaken out today because only
  // server components touch the helper that reads it, but a single client
  // component importing fetchAPI would have shipped it to every visitor with
  // nothing to warn anyone. Without the prefix that mistake fails loudly in
  // dev instead, as an undefined token.
  const envPath =
    process.env.FRONTEND_ENV_FILE ||
    path.resolve(process.cwd(), "..", "frontend", ".env");
  const key = "STRAPI_API_TOKEN";
  const newLine = `${key}=${result.accessKey}`;

  if (fs.existsSync(envPath)) {
    const contents = fs.readFileSync(envPath, "utf8");
    const updated = contents.match(new RegExp(`^${key}=`, "m"))
      ? contents.replace(new RegExp(`^${key}=.*`, "m"), newLine)
      : `${contents.trimEnd()}\n${newLine}\n`;
    fs.writeFileSync(envPath, updated, "utf8");
  } else {
    fs.writeFileSync(
      envPath,
      `${newLine}\nNEXT_PUBLIC_STRAPI_API_URL=http://127.0.0.1:1337\nNEXT_PUBLIC_SITE_URL=http://localhost:3000\nPLAUSIBLE_DOMAIN=\n`,
      "utf8",
    );
  }

  strapi.log.info(`✅ Created Public API Token — written to ${envPath}`);
}

/**
 * Sets up the "DonationAdmin" role with access to all donation admin endpoints.
 *
 * Uses a dedicated role rather than "authenticated" so that publicly registered
 * users-permissions accounts cannot access sensitive donation endpoints.
 */
async function bootstrapDonationPermissions(
  strapi: Core.Strapi,
): Promise<void> {
  type Role = { id: number };
  type Permission = { id: number; action: string };

  const ROLE_NAME = "DonationAdmin";

  // Read-only actions granted to DonationAdmin
  const allowedActions = [
    "plugin::users-permissions.user.me",
    "api::donation.donation.export",
    "api::donation.donation.findTransaction",
    "api::organization.organization.find",
    "plugin::admin-panel.donation.list", // new admin-panel plugin endpoints (Phase 2+)
    "plugin::admin-panel.donation.findOne",
    "plugin::admin-panel.donation.update", // write path — move a donation between transfer rounds
    "plugin::admin-panel.donor.list",
    "plugin::admin-panel.donor.findOne",
    "plugin::admin-panel.donor.updateEmailPreferences", // write path — which emails a donor gets
    "plugin::admin-panel.emailCampaign.list",
    "plugin::admin-panel.emailCampaign.options",
    "plugin::admin-panel.emailCampaign.findOne",
    "plugin::admin-panel.emailCampaign.check",
    "plugin::admin-panel.emailCampaign.preview",
    "plugin::admin-panel.emailCampaign.create", // write path — a draft email
    "plugin::admin-panel.emailCampaign.update", // write path — edit a draft
    "plugin::admin-panel.emailCampaign.remove", // write path — delete a draft
    "plugin::admin-panel.emailCampaign.duplicate", // write path — copy an email into a draft
    "plugin::admin-panel.emailCampaign.test", // sends to the signed-in admin only
    "plugin::admin-panel.emailCampaign.send", // sends to donors
    "plugin::admin-panel.emailCampaign.uploadImage", // write path — a picture for an email, into the media library
    "plugin::admin-panel.recurringDonation.list",
    "plugin::admin-panel.recurringDonation.findOne",
    "plugin::admin-panel.recurringDonation.grid",
    "plugin::admin-panel.transfer.list",
    "plugin::admin-panel.transfer.findOne",
    "plugin::admin-panel.transfer.preview",
    "plugin::admin-panel.transfer.unlinkedOutgoing",
    "plugin::admin-panel.transfer.create", // write path — create a transfer round
    "plugin::admin-panel.transfer.update", // write path — attach donations / link payments
    "plugin::admin-panel.transfer.remove", // write path — delete an empty transfer
    "plugin::admin-panel.organization.stats",
    "plugin::admin-panel.organization.monthlyTotals",
    "plugin::admin-panel.dashboard.stats",
    "plugin::admin-panel.dashboard.charts",
    "plugin::admin-panel.statement.preview",
    "plugin::admin-panel.statement.apply", // write path — bank-statement import
    "plugin::admin-panel.bankTransaction.list",
    "plugin::admin-panel.bankTransaction.summary",
    "plugin::admin-panel.bankTransaction.findOne",
    "plugin::admin-panel.bankTransaction.update", // write path — reclassify a bank line
    "plugin::admin-panel.bankTransactionFile.upload", // write path — attach a PDF to a payment
    "plugin::admin-panel.bankTransactionFile.download",
    "plugin::admin-panel.bankTransactionFile.remove", // write path — remove an attached PDF
    "plugin::admin-panel.gift.calls",
    "plugin::admin-panel.gift.called", // write path — a gift's call made, its number deleted
  ];

  // Defensive backstop for DonationAdmin. For an action whose *controller
  // method* was deleted entirely, users-permissions' own syncPermissions()
  // (runs during that plugin's bootstrap, before this one) already prunes
  // the stale row — this loop is a no-op for those in practice. It still
  // earns its keep for a route that gets disabled/re-scoped while the
  // controller method itself stays around, which syncPermissions can't see.
  const revokedActions = [
    "api::donation.donation.list", // superseded by plugin::admin-panel.donation.list
    "api::donation.donation.import",
    "api::donation.donation.deleteAll",
    "api::donation.donation.insertTransaction",
    "api::donation.donation.insertDonation",
    "api::donation.donation.migrateTips",
    "api::donation.donation.addDonationsToTransferByDate",
  ];

  // Find or create the dedicated DonationAdmin role
  let adminRole = await strapiTable<Role>(
    strapi,
    "plugin::users-permissions.role",
  ).findOne({
    where: { name: ROLE_NAME },
  });

  if (!adminRole) {
    adminRole = await strapiTable<Role>(
      strapi,
      "plugin::users-permissions.role",
    ).create({
      data: {
        name: ROLE_NAME,
        description:
          "Donation admin panel access (read-only, plus bank-statement import and transfer-round management)",
        type: "donation_admin",
      },
    });
    strapi.log.info(`✅ Created '${ROLE_NAME}' users-permissions role`);
  }

  // Grant any missing allowed permissions to DonationAdmin
  const existing = await strapiTable<Permission>(
    strapi,
    "plugin::users-permissions.permission",
  ).findMany({
    where: { role: adminRole.id, action: { $in: allowedActions } },
  });

  const existingSet = new Set(existing.map((p) => p.action));
  const missing = allowedActions.filter((a) => !existingSet.has(a));

  if (missing.length > 0) {
    await Promise.all(
      missing.map((action) =>
        strapi.db.query("plugin::users-permissions.permission").create({
          data: { action, role: adminRole.id },
        }),
      ),
    );
    strapi.log.info(
      `✅ Granted ${missing.length} permission(s) to '${ROLE_NAME}' role`,
    );
  } else {
    strapi.log.info(`✅ DonationAdmin permissions already set — skipping`);
  }

  // Revoke previously-granted write permissions from DonationAdmin
  const writePermsOnAdmin = await strapiTable<Permission>(
    strapi,
    "plugin::users-permissions.permission",
  ).findMany({
    where: { role: adminRole.id, action: { $in: revokedActions } },
  });

  if (writePermsOnAdmin.length > 0) {
    await Promise.all(
      writePermsOnAdmin.map((p) =>
        strapi.db
          .query("plugin::users-permissions.permission")
          .delete({ where: { id: p.id } }),
      ),
    );
    strapi.log.info(
      `✅ Revoked ${writePermsOnAdmin.length} write permission(s) from '${ROLE_NAME}' role`,
    );
  }

  // Revoke all donation admin permissions from 'authenticated' if previously granted
  const authenticatedRole = await strapiTable<Role>(
    strapi,
    "plugin::users-permissions.role",
  ).findOne({
    where: { type: "authenticated" },
  });

  if (authenticatedRole) {
    const allActions = [...allowedActions, ...revokedActions];
    const stalePerms = await strapiTable<Permission>(
      strapi,
      "plugin::users-permissions.permission",
    ).findMany({
      where: { role: authenticatedRole.id, action: { $in: allActions } },
    });

    if (stalePerms.length > 0) {
      await Promise.all(
        stalePerms.map((p) =>
          strapi.db
            .query("plugin::users-permissions.permission")
            .delete({ where: { id: p.id } }),
        ),
      );
      strapi.log.info(
        `✅ Revoked ${stalePerms.length} stale permission(s) from 'authenticated' role`,
      );
    }
  }
}

/**
 * Keeps Strapi's own upload endpoint (/api/upload) shut for everyone outside
 * Strapi's admin: no role and no API token may upload, whatever was ticked
 * in the admin. Uploads from outside it go through endpoints that check what
 * they take, such as the admin panel's pictures for emails. A "Full access"
 * token needs no permission, so the no-content-upload middleware refuses
 * the endpoint as well.
 */
async function closeContentUpload(strapi: Core.Strapi): Promise<void> {
  const upload = { action: { $startsWith: "plugin::upload." } };
  for (const uid of [
    "plugin::users-permissions.permission",
    "admin::api-token-permission",
  ] as const) {
    const granted = await strapiTable<{ id: number }>(strapi, uid).findMany({
      where: upload,
      select: ["id"],
    });
    if (granted.length > 0) {
      await strapi.db.query(uid).deleteMany({
        where: { id: { $in: granted.map((p) => p.id) } },
      });
      strapi.log.info(
        `✅ Revoked ${granted.length} upload permission(s) (${uid})`,
      );
    }
  }
}

/**
 * Strapi's admin shows the logos uploaded in Settings → Overview in place of
 * the ones in src/admin/, so any uploaded there are cleared: the admin's
 * branding is in the code. The uploaded files themselves are left where they
 * are.
 */
async function useCodeLogos(strapi: Core.Strapi): Promise<void> {
  const store = strapi.store({ type: "core", name: "admin" });
  const settings: unknown = await store.get({ key: "project-settings" });
  if (!isRecord(settings) || (!settings.menuLogo && !settings.authLogo)) {
    return;
  }
  await store.set({
    key: "project-settings",
    value: { ...settings, menuLogo: null, authLogo: null },
  });
  strapi.log.info("✅ Cleared the logos uploaded in Settings → Overview");
}

/**
 * Closes the second login path into the admin panel. The admin panel
 * authenticates through the Strapi admin bridge (see
 * src/api/admin-auth/controllers/admin-auth.ts), which validates Strapi admin
 * credentials and then issues its own users-permissions JWT. The Public role
 * must not also expose users-permissions' own login/register/password-reset
 * endpoints — otherwise anyone who can read a DonationAdmin's mailbox could
 * self-serve donor access via forgot-password, without ever knowing a Strapi
 * admin password.
 */
async function hardenPublicAuth(strapi: Core.Strapi): Promise<void> {
  type Role = { id: number };
  type Permission = { id: number; action: string };

  const blockedAuthActions = [
    "plugin::users-permissions.auth.callback", // POST /api/auth/local
    "plugin::users-permissions.auth.register",
    "plugin::users-permissions.auth.forgotPassword",
    "plugin::users-permissions.auth.resetPassword",
    "plugin::users-permissions.auth.connect", // OAuth providers — unused, disabled anyway
    "plugin::users-permissions.auth.emailConfirmation",
    "plugin::users-permissions.auth.sendEmailConfirmation",
    "plugin::users-permissions.auth.refresh",
    "plugin::users-permissions.auth.logout",
  ];

  const publicRole = await strapiTable<Role>(
    strapi,
    "plugin::users-permissions.role",
  ).findOne({ where: { type: "public" } });

  if (publicRole) {
    const stalePerms = await strapiTable<Permission>(
      strapi,
      "plugin::users-permissions.permission",
    ).findMany({
      where: { role: publicRole.id, action: { $in: blockedAuthActions } },
    });

    if (stalePerms.length > 0) {
      await Promise.all(
        stalePerms.map((p) =>
          strapi.db
            .query("plugin::users-permissions.permission")
            .delete({ where: { id: p.id } }),
        ),
      );
      strapi.log.info(
        `✅ Revoked ${stalePerms.length} users-permissions auth action(s) from 'public' role`,
      );
    }
  }

  // Public self-registration would let anyone squat a users-permissions
  // account on a future admin's email before that admin's first bridge
  // login claims it.
  const pluginStore = strapi.store({
    type: "plugin",
    name: "users-permissions",
  });
  const advancedRaw = await pluginStore.get({ key: "advanced" });
  const advanced = isRecord(advancedRaw) ? advancedRaw : null;

  if (advanced && advanced.allow_register !== false) {
    await pluginStore.set({
      key: "advanced",
      value: { ...advanced, allow_register: false },
    });
    strapi.log.info("✅ Disabled users-permissions public self-registration");
  }
}

/**
 * Every users-permissions account (now that public self-registration is off)
 * only exists to be bridged from a real Strapi admin login. If that admin is
 * deactivated, removed, or moved to a Strapi role that shouldn't have this
 * access any more (see BRIDGEABLE_ADMIN_ROLE_CODES), the bridged account must stop
 * working too — otherwise offboarding, or narrowing, a Strapi admin leaves a
 * working side door into donor data.
 *
 * Sweeps every users-permissions user, not just ones currently in
 * DonationAdmin — an operator moving someone to a different, more
 * restricted users-permissions role (which the bridge's own comment
 * suggests as an option) must not make them invisible to this check.
 *
 * Only ever blocks, never unblocks — if this incorrectly blocks someone,
 * restore access explicitly in the Strapi UI rather than relying on this to
 * self-heal.
 */
async function blockOrphanedDonationAdmins(strapi: Core.Strapi): Promise<void> {
  type UpUser = { id: number; email: string; blocked: boolean };
  type AdminUser = { email: string; roles?: Array<{ code: string }> };

  const [bridgedUsers, admins] = await Promise.all([
    strapiTable<UpUser>(strapi, "plugin::users-permissions.user").findMany({}),
    strapiTable<AdminUser>(strapi, "admin::user").findMany({
      where: { isActive: true },
      populate: ["roles"],
    }),
  ]);

  // Mirrors the allowlist admin-auth.ts uses to decide who gets bridged in —
  // an admin who's still active but lost the qualifying role is treated the
  // same as one who was deactivated outright.
  const eligibleEmails = new Set(
    admins
      .filter((a) =>
        (a.roles ?? []).some((r) => BRIDGEABLE_ADMIN_ROLE_CODES.has(r.code)),
      )
      .map((a) => a.email.toLowerCase()),
  );

  const toBlock = bridgedUsers.filter(
    (u) => !u.blocked && !eligibleEmails.has(u.email.toLowerCase()),
  );

  if (toBlock.length > 0) {
    await Promise.all(
      toBlock.map((u) =>
        strapi.db
          .query("plugin::users-permissions.user")
          .update({ where: { id: u.id }, data: { blocked: true } }),
      ),
    );
    strapi.log.info(
      `✅ Blocked ${toBlock.length} account(s) with no matching active, eligible Strapi admin`,
    );
  }
}

/**
 * Every per-IP defence in this app (the bridge login lockout, the global
 * limiter, the address recorded on each audit row) is only as good as
 * ctx.request.ip, and behind a reverse proxy that is the proxy's own address
 * unless SERVER_PROXY is on. That failure is completely silent at runtime —
 * the limiters still "work", they just all share one bucket — so say so at
 * startup rather than letting a missing env var look like a working defence.
 */
function warnIfProxyUntrusted(strapi: Core.Strapi): void {
  if (strapi.config.get("server.proxy.koa")) return;
  if (process.env.NODE_ENV !== "production") return;
  strapi.log.warn(
    "⚠️  SERVER_PROXY is off: every request will report the reverse proxy's " +
      "address, so rate limits are skipped wherever that address is internal " +
      "and audit rows cannot be attributed. Turn it on only once the proxy " +
      "overwrites X-Forwarded-For with the real client address.",
  );
}

/** A typo in INTERNAL_NETWORKS would silently leave the site rate-limited. */
function warnIfInternalNetworksInvalid(strapi: Core.Strapi): void {
  const { invalid } = parseNetworks(
    configuredNetworks(process.env.INTERNAL_NETWORKS),
  );
  if (invalid.length === 0) return;
  strapi.log.warn(
    `⚠️  INTERNAL_NETWORKS: ignoring ${invalid.join(", ")}; ` +
      'give networks as "address/prefix", e.g. 172.41.0.0/24.',
  );
}

export default {
  async register({ strapi }: { strapi: Core.Strapi }) {
    await errorReporting;
    requireImageDescriptions(strapi);
    guardOrganizationDeletes(strapi);
    requireUsableGiftSplit(strapi);
    requireSplitOrganizationsKept(strapi);
  },

  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    // CRITICAL: Prevent data loss from unmigrated Strapi donation tables
    // Check if Strapi database still contains donation data that hasn't been migrated
    try {
      // Connect to Strapi database to check for legacy donation data
      const strapiDbConnection = strapi.db.connection;

      // Check if Strapi still has donation tables with data
      // First check if table exists
      const tableCheck = await strapiDbConnection.raw(`
        SELECT COUNT(*) as count FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'donations'
      `);

      const hasDonationTable = Number(tableCheck.rows[0]?.count) > 0;
      let donationCount = 0;

      // If table exists, count rows
      if (hasDonationTable) {
        const rowCheck = await strapiDbConnection.raw(
          `SELECT COUNT(*) as count FROM donations`,
        );
        donationCount = Number(rowCheck.rows[0]?.count) || 0;
      }

      if (hasDonationTable && donationCount > 0) {
        // One call, so it's reported once, as what it is
        console.error(
          namedError(
            "UnmigratedDonations",
            [
              `❌ CRITICAL ERROR: DONATION DATA LOSS PREVENTION: the Strapi database has ${donationCount} donations that have NOT been migrated`,
              "═══════════════════════════════════════════════════════════════",
              "Starting Strapi with the current code will DELETE these donation tables",
              "because the schema.json files have been removed.",
              "",
              "🛑 YOU MUST MIGRATE YOUR DONATION DATA FIRST!",
              "",
              "Migration steps:",
              "  1. Review the migration guide: docs/completed-migrations/MIGRATION_PLAN.md",
              "  2. Set up Drizzle database (DRIZZLE_DATABASE_NAME in .env)",
              "  3. Run: node docs/completed-migrations/scripts/02-migrate-to-drizzle.js",
              "  4. Verify migration completed successfully",
              "  5. Restart Strapi",
              "",
              "If you've already migrated and see this error:",
              "  - Check that migration completed (verify Drizzle database has data)",
              "  - The old Strapi donation tables can be dropped manually after verification",
              "═══════════════════════════════════════════════════════════════",
            ].join("\n"),
          ),
        );
        await flushErrorReports();
        process.exit(1);
      }

      // If no Strapi donation data, verify Drizzle is configured (unless fresh install)
      // Check if we have organizations (indicates not a fresh install)
      const orgCount = await strapiDbConnection
        .raw(
          `
        SELECT COUNT(*) as count FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'organizations'
      `,
        )
        .then((result) => Number(result.rows[0]?.count) || 0);

      const hasOrganizations = orgCount > 0;

      if (hasOrganizations) {
        // Not a fresh install, verify Drizzle is set up
        try {
          await pool.query("SELECT 1");
          strapi.log.info("✅ Drizzle database connection verified");
        } catch (error: unknown) {
          console.error(
            namedError(
              "DonationsDatabaseUnreachable",
              [
                "❌ WARNING: Cannot connect to Drizzle database",
                `Error: ${describeError(error)}`,
                "",
                "This appears to be an existing installation, but Drizzle is not configured.",
                "Please ensure:",
                "  - DRIZZLE_DATABASE_NAME environment variable is set",
                "  - Database connection details are correct in .env",
                "  - Drizzle database exists and is accessible",
                "",
                "Current environment:",
                `  - DRIZZLE_DATABASE_NAME: ${process.env.DRIZZLE_DATABASE_NAME || "❌ NOT SET"}`,
                `  - DATABASE_HOST: ${process.env.DATABASE_HOST || "localhost"}`,
                `  - DATABASE_PORT: ${process.env.DATABASE_PORT || "5432"}`,
              ].join("\n"),
              error,
            ),
          );
        }
      } else {
        // Fresh installation - Drizzle will be set up during first donation
        strapi.log.info(
          "Fresh installation detected - Drizzle will be configured when needed",
        );
      }
    } catch (error: unknown) {
      console.error(
        namedError(
          "StartupValidationFailed",
          [
            `❌ Error during startup validation: ${describeError(error)}`,
            "If this persists, check database connectivity",
          ].join("\n"),
          error,
        ),
      );
      // Don't exit - let Strapi handle DB connection errors
    }

    await safely(strapi, "ensureLocales", () => ensureLocales(strapi));
    await safely(strapi, "migrateImageFields", () =>
      migrateImageFields(strapi),
    );
    await safely(strapi, "grantAllLocales", () => grantAllLocales(strapi));
    await safely(strapi, "bootstrapApiToken", () => bootstrapApiToken(strapi));
    await safely(strapi, "bootstrapDonationPermissions", () =>
      bootstrapDonationPermissions(strapi),
    );
    await safely(strapi, "hardenPublicAuth", () => hardenPublicAuth(strapi));
    await safely(strapi, "closeContentUpload", () =>
      closeContentUpload(strapi),
    );
    await safely(strapi, "blockOrphanedDonationAdmins", () =>
      blockOrphanedDonationAdmins(strapi),
    );
    await safely(strapi, "useCodeLogos", () => useCodeLogos(strapi));
    warnIfProxyUntrusted(strapi);
    warnIfInternalNetworksInvalid(strapi);

    strapi.server.httpServer.on("request", (_req, res) => {
      inFlightRequests += 1;
      res.once("close", () => {
        inFlightRequests -= 1;
      });
    });
  },

  /**
   * Let requests in progress finish before Strapi shuts down. Strapi's own
   * shutdown destroys every open connection, mid-request ones included, and
   * only then closes the server. A request cut off that way reaches nginx as
   * a closed connection, which it retries on the other worker — including a
   * donation POST that had already written its rows, so the retry would
   * write them again. Strapi runs this hook before that point.
   *
   * Closing the server first means new connections are refused, which nginx
   * can safely retry elsewhere because the request never got in; the ones
   * already inside get up to SHUTDOWN_DRAIN_MS to be answered. An email
   * being sent finishes the copy in hand meanwhile. That wait is here, not
   * in the plugin's own destroy, which Strapi runs before this one, while
   * the server still takes requests.
   */
  async destroy({ strapi }: { strapi: Core.Strapi }) {
    const { httpServer } = strapi.server;
    if (httpServer.listening) httpServer.close();
    await Promise.all([drainRequests(strapi), stopSending(), stopGifts()]);
    await flushErrorReports();
  },
};

/** Wait for the requests in progress to be answered, for a while. */
async function drainRequests(strapi: Core.Strapi): Promise<void> {
  const deadline = Date.now() + SHUTDOWN_DRAIN_MS;
  while (inFlightRequests > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (inFlightRequests > 0) {
    strapi.log.warn(
      `⚠️ Shutting down with ${inFlightRequests} request(s) still unanswered after ${SHUTDOWN_DRAIN_MS / 1000}s`,
    );
  }
}
