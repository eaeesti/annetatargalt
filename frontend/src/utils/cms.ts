import qs from "qs";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";
import type {
  StrapiDonationSection,
  StrapiEmailPreferencesSection,
  StrapiGiftOpenSection,
  StrapiGlobal,
  StrapiPage,
  StrapiSpecialPage,
  StrapiBlogPost,
  StrapiOrganization,
  StrapiCause,
} from "@/types/generated/strapi";
import { DEFAULT_LOCALE, localePrefix, pagePath, type Locale } from "./locale";
import { getStrapiURL, readStrapiJson, StrapiHttpError } from "./strapi";

type SpecialPageEntity = StrapiCause | StrapiOrganization | StrapiBlogPost;
function headersWithAuthToken(): { headers: { Authorization: string } } {
  // Server-only by design — see the note in the backend bootstrap that writes
  // this value. Never give it a NEXT_PUBLIC_ prefix: this token can read every
  // contact submission, and that prefix would inline it into any client bundle
  // that reaches this helper.
  const token = process.env.STRAPI_API_TOKEN;

  return { headers: { Authorization: `Bearer ${token}` } };
}

/**
 * Whether this request is an editor's preview (see app/api/preview), which
 * shows drafts. Outside a request, such as while building, it never is.
 */
export async function isPreview(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

/** A GET from Strapi's REST API, its body trusted as in readStrapiJson. */
export async function fetchAPI<T>(
  path: string,
  urlParamsObject: Record<string, unknown> = {},
  options: RequestInit = {},
): Promise<T> {
  // A preview shows each document's latest draft, fresh on every load. A
  // document without drafts answers with what it has.
  const preview = await isPreview();
  try {
    // Merge default and user options
    const mergedOptions = {
      ...(preview
        ? { cache: "no-store" as const }
        : { next: { revalidate: 60 } }),
      headers: {
        "Content-Type": "application/json",
      },
      ...options,
    };

    // Build request URL
    const queryString = qs.stringify(
      preview ? { ...urlParamsObject, status: "draft" } : urlParamsObject,
    );
    const requestUrl = `${getStrapiURL(
      `/api${path}${queryString ? `?${queryString}` : ""}`,
    )}`;

    // Trigger API call
    const response = await fetch(requestUrl, mergedOptions);

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error(
          `Strapi rejected the API token (HTTP ${response.status}) for GET /api${path}. ` +
            "This usually means STRAPI_API_TOKEN in frontend/.env no longer matches a token " +
            "in the running Strapi database — which happens after restoring a production DB dump. " +
            "Fix: open http://localhost:1337/admin → Settings → API Tokens → regenerate the token, " +
            "put the new value in frontend/.env, and restart the frontend.",
        );
      }
      const body = await response.text().catch(() => "");
      throw new StrapiHttpError(
        `Strapi returned HTTP ${response.status} for GET /api${path}` +
          (body ? `: ${body.slice(0, 300)}` : ""),
        response.status,
      );
    }

    // Awaited here so that a body that isn't JSON is caught below.
    return await readStrapiJson<T>(response);
  } catch (error) {
    // rethrow our own descriptive errors untouched
    if (
      error instanceof Error &&
      (error.message.startsWith("Strapi rejected") ||
        error.message.startsWith("Strapi returned"))
    ) {
      throw error;
    }
    console.error(`Failed to fetch ${path}:`, error);
    throw new Error(
      `Could not reach Strapi at ${getStrapiURL()} for GET /api${path}. ` +
        "Check that the backend is running (pnpm dev) and NEXT_PUBLIC_STRAPI_API_URL is set.",
    );
  }
}

/**
 * Every entry of a collection. Strapi answers a list in pages, 25 entries
 * long unless asked for more and at most 100, so a site with more pages,
 * posts or organizations than that needs them all fetched.
 */
export async function fetchAllAPI<T>(
  path: string,
  urlParamsObject: Record<string, unknown> = {},
  options: RequestInit = {},
): Promise<T[]> {
  const entries: T[] = [];
  for (let page = 1; ; page++) {
    const response = await fetchAPI<{
      data?: T[];
      meta?: { pagination?: { pageCount?: number } };
    }>(
      path,
      { ...urlParamsObject, pagination: { page, pageSize: 100 } },
      options,
    );
    entries.push(...(response.data ?? []));
    if (page >= (response.meta?.pagination?.pageCount ?? 1)) return entries;
  }
}

export async function getPageBySlug(
  slug: string,
  locale: Locale,
): Promise<StrapiPage> {
  const path = "/pages";
  const options = headersWithAuthToken();
  // populate "*" includes localizations: the page's slug in the other language.
  const urlParamsObject = {
    filters: { slug },
    locale,
    populate: "*",
  };

  const response = await fetchAPI<{ data: StrapiPage[] }>(
    path,
    urlParamsObject,
    options,
  );

  if (!response.data || response.data.length === 0) {
    notFound();
  }

  try {
    // In Strapi v5, data is returned flat (not nested under attributes)
    return response.data[0];
  } catch (error) {
    notFound();
  }
}

/**
 * A language's global settings, or null when it has none yet. Callers outside
 * a page render use this; pages use getGlobal().
 */
export async function findGlobal(locale: Locale): Promise<StrapiGlobal | null> {
  const path = "/global";
  const options = headersWithAuthToken();
  const urlParamsObject = { locale, populate: "*" };

  try {
    const response = await fetchAPI<{ data: StrapiGlobal }>(
      path,
      urlParamsObject,
      options,
    );
    // Singleton types return data directly (not in an array)
    return response.data;
  } catch (error) {
    if (error instanceof StrapiHttpError && error.status === 404) return null;
    throw error;
  }
}

/** A language's global settings; a language without them has no site. */
export async function getGlobal(locale: Locale): Promise<StrapiGlobal> {
  const global = await findGlobal(locale);
  if (!global) notFound();
  return global;
}

type SpecialPageWithPattern = StrapiSpecialPage & {
  slugPattern: string;
  collectionType: string;
};

export async function getSpecialPages(
  locale: Locale,
): Promise<SpecialPageWithPattern[]> {
  const path = "/special-pages";
  const options = headersWithAuthToken();
  const urlParamsObject = { locale, populate: "*" };

  const specialPages = await fetchAllAPI<StrapiSpecialPage>(
    path,
    urlParamsObject,
    options,
  );

  // In Strapi v5, data is returned flat (not nested under attributes)
  return specialPages.filter(
    (page): page is SpecialPageWithPattern =>
      Boolean(page?.slugPattern) && Boolean(page?.collectionType),
  );
}

export async function findSpecialPage(
  slug: string,
  locale: Locale,
): Promise<{ page: SpecialPageWithPattern; entity: SpecialPageEntity } | null> {
  // Each language has its own special pages, so its own slug patterns.
  const specialPages = await getSpecialPages(locale);

  const foundSpecialPage = specialPages.find((specialPage) =>
    new RegExp(specialPage.slugPattern).test(slug),
  );

  if (!foundSpecialPage) return null;

  const match = slug.match(new RegExp(foundSpecialPage.slugPattern));
  if (!match) return null;
  const endpoint = match[1];

  const entity = await getEntityBySlug(
    foundSpecialPage.collectionType,
    endpoint,
    locale,
  );

  return { page: foundSpecialPage, entity };
}

export async function getEntityBySlug(
  type: string,
  slug: string,
  locale: Locale,
): Promise<SpecialPageEntity> {
  const path = `/${type}`;
  const options = headersWithAuthToken();
  const urlParamsObject = {
    filters: { slug },
    locale,
    populate: "*",
  };

  const response = await fetchAPI<{ data: SpecialPageEntity[] }>(
    path,
    urlParamsObject,
    options,
  );

  if (!response.data || response.data.length === 0) {
    notFound();
  }

  try {
    // In Strapi v5, data is returned flat (already includes id)
    return response.data[0];
  } catch (error) {
    notFound();
  }
}

/**
 * The same document in another language, or null when it has no translation
 * there (Strapi answers 404).
 */
export async function fetchEntityInLocale(
  type: string,
  documentId: string,
  locale: Locale,
): Promise<SpecialPageEntity | null> {
  try {
    const response = await fetchAPI<{ data?: SpecialPageEntity }>(
      `/${type}/${documentId}`,
      { locale, populate: "*" },
      headersWithAuthToken(),
    );
    return response.data ?? null;
  } catch {
    return null;
  }
}

const EMAIL_PREFERENCES_SECTION: StrapiEmailPreferencesSection["__component"] =
  "sections.email-preferences-section";

/** The path of the page with the email settings in a language, if any. */
async function findEmailPreferencesPage(
  locale: Locale,
): Promise<string | null> {
  const pages = await fetchAllAPI<{
    slug: string | null;
    sections?: { __component: string }[] | null;
  }>(
    "/pages",
    {
      locale,
      fields: ["slug"],
      populate: {
        sections: {
          on: { [EMAIL_PREFERENCES_SECTION]: { fields: ["title"] } },
        },
      },
    },
    headersWithAuthToken(),
  );
  const page = pages.find((p) =>
    p.sections?.some((s) => s.__component === EMAIL_PREFERENCES_SECTION),
  );
  return page?.slug ? pagePath(page.slug, locale) : null;
}

/**
 * Where donors choose which emails to get, in a language: the page that has
 * the section for it, wherever the CMS has that page now. The links in our
 * emails come to the site, which looks it up, so a page renamed in the CMS
 * breaks no link already sent. The Estonian page when the language has
 * none, and the language's front page when there's none at all or the CMS
 * can't be read, with a line in the log.
 */
export async function emailPreferencesPath(locale: Locale): Promise<string> {
  try {
    const page = await findEmailPreferencesPage(locale);
    if (page) return page;
    console.error(`No page in "${locale}" has the email settings`);
    if (locale !== DEFAULT_LOCALE) {
      const estonian = await findEmailPreferencesPage(DEFAULT_LOCALE);
      if (estonian) return estonian;
    }
  } catch (error) {
    console.error(`The email settings page couldn't be found: ${error}`);
  }
  return localePrefix(locale) || "/";
}

const DONATION_SECTION: StrapiDonationSection["__component"] =
  "sections.donation-section";
const GIFT_OPEN_SECTION: StrapiGiftOpenSection["__component"] =
  "sections.gift-open-section";

/** A page as it is on the site, or as last saved in the CMS. */
type GiftFormStatus = "published" | "draft";

/**
 * The slug of the page with the gift form in a language, if any: on the
 * site, or as last saved (see findGiftFormSection).
 */
async function findGiftFormSlug(
  locale: Locale,
  status: GiftFormStatus,
): Promise<string | null> {
  const pages = await fetchAllAPI<{
    slug: string | null;
    sections?: { __component: string; gift?: unknown }[] | null;
  }>(
    "/pages",
    {
      locale,
      status,
      fields: ["slug"],
      populate: {
        sections: {
          on: {
            [DONATION_SECTION]: {
              fields: ["title"],
              populate: { gift: { fields: ["openButtonText"] } },
            },
          },
        },
      },
    },
    headersWithAuthToken(),
  );
  return (
    pages.find((p) =>
      p.sections?.some((s) => s.__component === DONATION_SECTION && s.gift),
    )?.slug ?? null
  );
}

/**
 * The gift form's section in a language, with all its texts: the gift's
 * own page shows them, and the form's preview in the recipient's language.
 * Null when the language has no gift form, or the CMS can't be read. As
 * last saved ("draft") is for a form taken off the site, after Christmas
 * say, while the gifts it sent still link to their page.
 */
export async function findGiftFormSection(
  locale: Locale,
  status: GiftFormStatus = "published",
): Promise<StrapiDonationSection | null> {
  try {
    const slug = await findGiftFormSlug(locale, status);
    if (!slug) return null;
    const response = await fetchAPI<{ data: StrapiPage[] }>(
      "/pages",
      { filters: { slug }, locale, status, populate: "*" },
      headersWithAuthToken(),
    );
    const section = response.data?.[0]?.sections?.find(
      (s) => s.__component === DONATION_SECTION && s.gift,
    );
    return section?.__component === DONATION_SECTION ? section : null;
  } catch (error) {
    console.error(`The gift form couldn't be read: ${error}`);
    return null;
  }
}

/**
 * The path of the gift form's page in a language, for links to it: null
 * when the language has none on the site, or the CMS can't be read.
 */
export async function findGiftFormPath(locale: Locale): Promise<string | null> {
  try {
    const slug = await findGiftFormSlug(locale, "published");
    return slug ? pagePath(slug, locale) : null;
  } catch (error) {
    console.error(`The gift form couldn't be found: ${error}`);
    return null;
  }
}

/** The path of the gift's own page in a language, if any. */
async function findGiftPage(locale: Locale): Promise<string | null> {
  const pages = await fetchAllAPI<{
    slug: string | null;
    sections?: { __component: string }[] | null;
  }>(
    "/pages",
    {
      locale,
      fields: ["slug"],
      populate: {
        sections: { on: { [GIFT_OPEN_SECTION]: { fields: ["id"] } } },
      },
    },
    headersWithAuthToken(),
  );
  const page = pages.find((p) =>
    p.sections?.some((s) => s.__component === GIFT_OPEN_SECTION),
  );
  return page?.slug ? pagePath(page.slug, locale) : null;
}

/**
 * Where a gift's link goes: the gift's own page, in a language, which opens
 * the gift whose token is in the link. Looked up as the email settings page
 * is (emailPreferencesPath), with the Estonian page when the language has
 * none, and the front page when there's none at all.
 */
export async function giftPath(locale: Locale): Promise<string> {
  try {
    const page = await findGiftPage(locale);
    if (page) return page;
    console.error(`No page in "${locale}" opens a gift`);
    if (locale !== DEFAULT_LOCALE) {
      const estonian = await findGiftPage(DEFAULT_LOCALE);
      if (estonian) return estonian;
    }
  } catch (error) {
    console.error(`The gift page couldn't be found: ${error}`);
  }
  return localePrefix(locale) || "/";
}

/** A page for the sitemap, and which document it is in every language. */
export interface SitemapPage {
  slug: string;
  /** The same in each language a document has: its type and documentId. */
  document: string;
}

/** Every public page in a language: CMS pages, causes, organizations, posts. */
export async function getSitemapPages(locale: Locale): Promise<SitemapPage[]> {
  const options = headersWithAuthToken();
  const urlParamsObject = { locale, populate: "*" };

  const pages = await fetchAllAPI<StrapiPage>(
    "/pages",
    urlParamsObject,
    options,
  );
  // In Strapi v5, data is returned flat (not nested under attributes)
  // Unlisted pages are reachable by their link only, so they're left out.
  const pageEntries = pages.flatMap((page) =>
    page.slug && !page.metadata?.unlisted
      ? [{ slug: page.slug, document: `page:${page.documentId}` }]
      : [],
  );

  const causes = await fetchAllAPI<{
    documentId: string;
    slug: string;
    organizations?: Array<{ documentId: string; slug: string }>;
  }>("/causes", urlParamsObject, options);
  const causeEntries = causes.flatMap((cause) => [
    { slug: cause.slug, document: `cause:${cause.documentId}` },
    ...(cause.organizations ?? []).map((organization) => ({
      slug: `${cause.slug}/${organization.slug}`,
      document: `organization:${organization.documentId}`,
    })),
  ]);

  const blogPosts = await getBlogPosts(locale);
  const global = await getGlobal(locale);
  const postEntries = blogPosts.flatMap((blogPost) =>
    blogPost.slug
      ? [
          {
            slug: `${global?.blogSlug || "blog"}/${blogPost.slug}`,
            document: `post:${blogPost.documentId}`,
          },
        ]
      : [],
  );

  return [...pageEntries, ...causeEntries, ...postEntries];
}

export async function getBlogPosts(locale: Locale): Promise<StrapiBlogPost[]> {
  const path = "/blog-posts";
  const options = headersWithAuthToken();
  const urlParamsObject = { locale, populate: "*", sort: "date:desc" };

  // In Strapi v5, data is returned flat (not nested under attributes)
  return fetchAllAPI<StrapiBlogPost>(path, urlParamsObject, options);
}

export async function getOrganizations(
  locale: Locale,
): Promise<StrapiOrganization[]> {
  const path = "/organizations";
  const options = headersWithAuthToken();
  const urlParamsObject = {
    locale,
    populate: "*",
    sort: "title:asc",
    // An inactive organization takes no donations, so it isn't listed.
    filters: {
      active: { $eq: true },
      cause: {
        id: {
          $notNull: true,
        },
      },
    },
  };

  // In Strapi v5, data is returned flat (already includes id)
  return fetchAllAPI<StrapiOrganization>(path, urlParamsObject, options);
}
