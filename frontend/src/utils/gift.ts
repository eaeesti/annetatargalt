/*
 * A donation given as a present: what the gift form and the recipient's page
 * get from the backend, and the dates and numbers the form checks. The
 * backend checks them again; its limits come from it (/api/gift/options).
 */
import type { StrapiGlobal } from "@/types/generated/strapi";
import type { Locale } from "./locale";
import Proportions from "./proportions";
import type { CauseData, ProportionKey } from "./proportions";
import { scaleShares } from "./split";
import { getStrapiURL, readStrapiJson } from "./strapi";

export type GiftDelivery = "email" | "call";
export type GiftChooser = "donor" | "recipient";

/** A wrapping paper, as the backend draws it in the email (gift-wrappers). */
export interface GiftWrapper {
  id: string;
  paper: string;
  /** Rows of characters, taken in turn and repeated across; none if plain */
  pattern: string[];
  /** Each character's colour */
  inks: Record<string, string>;
  ribbon: string;
}

export interface GiftOptions {
  wrappers: GiftWrapper[];
  /**
   * The papers the box's picture is drawn in, by their keys in its
   * address: those offered first, in their order, then those only gifts
   * already made have, which their emails show. None from a backend from
   * before the box was one picture
   */
  boxes?: { key: string; wrapper: GiftWrapper }[];
  /**
   * The colours bows are drawn in ("#rrggbb"): the papers' ribbons, and
   * those of papers only gifts already made still have, for their emails
   */
  ribbons: string[];
  messageMaxLength: Record<GiftDelivery, number>;
  /** How many days ahead a gift can be set to arrive */
  scheduleDays: number;
  /** The hour in Estonia from which a call can't be for today any more */
  callTodayUntilHour: number;
}

/**
 * What the backend's gift form offers, for the site's server: kept an
 * hour, unless asked for `fresh`. Null when the backend can't say.
 */
export async function fetchGiftOptions(
  fresh = false,
): Promise<GiftOptions | null> {
  try {
    const response = await fetch(
      getStrapiURL("/api/gift/options"),
      fresh ? { cache: "no-store" } : { next: { revalidate: 3600 } },
    );
    if (!response.ok) return null;
    return await readStrapiJson<GiftOptions>(response);
  } catch {
    return null;
  }
}

/** How far ahead a gift can arrive, and until when today a call can. */
export type ArrivalLimits = Pick<
  GiftOptions,
  "scheduleDays" | "callTodayUntilHour"
>;

/** A gift as its recipient's page shows it. */
export interface GiftView {
  recipientName: string;
  /** Who it's from, in the donor's words */
  senderName: string;
  message: string | null;
  /** In cents */
  amount: number;
  locale: Locale;
  wrapper: GiftWrapper;
  chooser: GiftChooser;
  /** Whether the recipient can still choose where it goes */
  choosing: boolean;
  chooseBy: string | null;
  /** "recipient", or "default" when their time ran out */
  chosenBy: string | null;
  split: { organizationInternalId: string; title: string; amount: number }[];
}

/** A gift's token, as its page keeps it (see email-settings-token). */
export const GIFT_TOKEN = { field: "gift", key: "giftToken" };

/** The gift settings the site's settings (Global) have. */
export interface GiftSettings {
  /** The smallest gift, in euros */
  minimum: number;
  /** How many days the recipient has to choose */
  chooseDays: number;
  /** Where a gift goes until the recipient chooses: whole percents */
  defaultSplit: { organizationInternalId: string; percent: number }[];
}

/**
 * The gift settings, read as the backend reads them (its giftSettings):
 * null when they aren't all there, or the split doesn't add up to 100%,
 * and the backend refuses every gift.
 */
export function giftSettings({
  giftMinimumAmount,
  giftChooseDays,
  giftDefaultSplit,
}: Pick<
  StrapiGlobal,
  "giftMinimumAmount" | "giftChooseDays" | "giftDefaultSplit"
>): GiftSettings | null {
  const defaultSplit = giftDefaultSplit.flatMap(
    ({ organizationInternalId, percent }) => {
      const id = organizationInternalId?.trim();
      return id && typeof percent === "number"
        ? [{ organizationInternalId: id, percent }]
        : [];
    },
  );
  if (typeof giftMinimumAmount !== "number" || giftMinimumAmount < 1) {
    return null;
  }
  if (typeof giftChooseDays !== "number" || giftChooseDays < 1) return null;
  if (
    defaultSplit.some(
      ({ percent }) => !Number.isInteger(percent) || percent <= 0,
    ) ||
    defaultSplit.reduce((sum, { percent }) => sum + percent, 0) !== 100
  ) {
    return null;
  }
  return {
    minimum: giftMinimumAmount,
    chooseDays: giftChooseDays,
    defaultSplit,
  };
}

const TIME_ZONE = "Europe/Tallinn";

/** The day and hour it is in Estonia: "2026-12-24" and 9. */
export function estonianNow(now = new Date()): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    hour: Number(part("hour")),
  };
}

/** A day some days after another, both written "2026-12-24". */
export function daysAfter(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

/**
 * Whether a gift can be set to arrive then: from now (an email at a later
 * hour, a call today until the evening) to `scheduleDays` days ahead.
 */
export function canArrive(
  delivery: GiftDelivery,
  date: string,
  hour: number,
  { scheduleDays, callTodayUntilHour }: ArrivalLimits,
  now = new Date(),
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const today = estonianNow(now);
  if (date < today.date || date > daysAfter(today.date, scheduleDays - 1)) {
    return false;
  }
  if (date > today.date) return true;
  return delivery === "call"
    ? today.hour < callTodayUntilHour
    : hour > today.hour;
}

/** A number to call: 7 to 15 digits, with spaces, dashes and brackets. */
export function validatePhone(phone: string): boolean {
  if (!/^\+?[\d\s\-()]+$/.test(phone.trim())) return false;
  const digits = phone.replace(/[^\d]/g, "").length;
  return digits >= 7 && digits <= 15;
}

/**
 * "24.12.2026" or "24 December": numbers in Estonian, where a month's name
 * would have to be inflected to fit the sentence.
 */
export function giftDay(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "et-EE", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: locale === "en" ? "long" : "2-digit",
    ...(locale === "en" ? {} : { year: "numeric" }),
  }).format(date);
}

/**
 * An amount split by whole percents, in cents, as the backend splits a gift
 * until its recipient chooses: each share rounded down, the cents left
 * handed out one each, the largest remainders first, and a share that comes
 * to nothing left out.
 */
export function splitByPercent(
  totalCents: number,
  split: { organizationInternalId: string; percent: number }[],
): { organizationInternalId: string; amount: number }[] {
  const shares = split.map(({ organizationInternalId, percent }) => {
    const exact = totalCents * percent;
    const amount = Math.floor(exact / 100);
    return { organizationInternalId, amount, remainder: exact - amount * 100 };
  });
  let left = totalCents - shares.reduce((sum, { amount }) => sum + amount, 0);
  const byRemainder = [...shares].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; left > 0 && byRemainder.length > 0; i++, left--) {
    byRemainder[i % byRemainder.length].amount++;
  }
  return shares
    .filter(({ amount }) => amount > 0)
    .map(({ organizationInternalId, amount }) => ({
      organizationInternalId,
      amount,
    }));
}

/**
 * A split by organization as the donation form's choice of causes: each
 * cause with its organizations' shares, and support for the platform as
 * one of them. An organization in no cause is left out.
 */
export function proportionsOfSplit(
  choices: { data: CauseData[] },
  split: { organizationInternalId: string; percent: number }[],
): Proportions {
  let proportions = Proportions.fromStrapiDataNoneChosen(choices.data);
  const keys: ProportionKey[] = [];
  const shares: number[] = [];
  for (const cause of choices.data) {
    const inCause = split.filter(({ organizationInternalId }) =>
      cause.organizations.some(
        ({ internalId }) => internalId === organizationInternalId,
      ),
    );
    const total = inCause.reduce((sum, { percent }) => sum + percent, 0);
    if (total === 0) continue;
    keys.push(cause.id);
    shares.push(total);
    // Its organizations' shares of it, in whole percents adding up to 100
    const percents = scaleShares(
      inCause.map(({ percent }) => percent),
      100,
    );
    const within = new Map(
      inCause.map(({ organizationInternalId }, i) => [
        organizationInternalId,
        percents[i],
      ]),
    );
    proportions = proportions.withSubProportions(
      cause.id,
      new Proportions(
        cause.organizations.flatMap(({ internalId, fund }) =>
          internalId
            ? [[internalId, { proportion: within.get(internalId) ?? 0, fund }]]
            : [],
        ),
      ),
    );
  }
  return proportions.withShares(keys, shares);
}
