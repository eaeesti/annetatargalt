/**
 * A donation given as a present: what the gift form may ask for, when the
 * recipient hears of it, and how its money is split until they choose.
 */
import { validateEmail } from "./donation";
import {
  estonianDate,
  estonianHour,
  estonianMidnight,
  estonianTime,
} from "./estonian-time";
import { GIFT_WRAPPERS, type GiftWrapper } from "./gift-wrappers";
import { isRecord } from "./narrow";
import { toLocale, type Locale } from "./locale";

export const GIFT_DELIVERIES = ["email", "call"] as const;
export type GiftDelivery = (typeof GIFT_DELIVERIES)[number];

export const GIFT_CHOOSERS = ["donor", "recipient"] as const;
export type GiftChooser = (typeof GIFT_CHOOSERS)[number];

/** The longest message, in characters: a call's is read out, so shorter. */
export const MESSAGE_MAX_LENGTH: Record<GiftDelivery, number> = {
  email: 500,
  call: 200,
};

/** How far ahead a gift can be set to arrive. */
export const SCHEDULE_DAYS = 31;

/** How long before the recipient's time runs out they're reminded. */
export const REMIND_BEFORE_MS = 2 * 24 * 60 * 60 * 1000;

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The hour in Estonia from which a call can't be for today any more: the
 * team, told in the daytime, has to have time to make it.
 */
export const CALL_TODAY_UNTIL_HOUR = 18;

/**
 * How long a gift's recipient's address or number is kept while its
 * donation isn't paid: a payment left that long was abandoned.
 */
export const UNPAID_KEPT_MS = 7 * DAY_MS;

/**
 * How long what's personal in a gift is kept once it's done with: settled
 * where it goes, its email sent when the donor chose, or its call made (or
 * its day long gone). Its page goes with it.
 */
export const DONE_KEPT_MS = 14 * DAY_MS;

/** The gift settings the site's settings (Global) have. */
export interface GiftSettings {
  /** The smallest gift, in cents */
  minimumCents: number;
  /** How many days the recipient has to choose */
  chooseDays: number;
  /** Where a gift goes until the recipient chooses: whole percents */
  defaultSplit: { organizationInternalId: string; percent: number }[];
}

/**
 * The settings, from what Strapi has: null when they aren't all there, or
 * the split doesn't add up to 100%, and the gift page can't be used.
 */
export function giftSettings(global: {
  giftMinimumAmount?: number | null;
  giftChooseDays?: number | null;
  giftDefaultSplit?:
    | { organizationInternalId?: string | null; percent?: number | null }[]
    | null;
}): GiftSettings | null {
  const minimum = global.giftMinimumAmount;
  const days = global.giftChooseDays;
  const split = (global.giftDefaultSplit ?? []).flatMap(
    ({ organizationInternalId, percent }) =>
      organizationInternalId?.trim() && typeof percent === "number"
        ? [{ organizationInternalId: organizationInternalId.trim(), percent }]
        : [],
  );
  if (typeof minimum !== "number" || minimum < 1) return null;
  if (typeof days !== "number" || days < 1) return null;
  if (split.some(({ percent }) => !Number.isInteger(percent) || percent <= 0))
    return null;
  if (split.reduce((sum, { percent }) => sum + percent, 0) !== 100) return null;
  return {
    minimumCents: Math.round(minimum * 100),
    chooseDays: days,
    defaultSplit: split,
  };
}

/**
 * An amount split by whole percents, in cents: each share rounded down, and
 * the cents that leaves handed out one each, the largest remainders first,
 * so the shares add up to the whole.
 */
export function splitByPercent(
  totalCents: number,
  split: GiftSettings["defaultSplit"],
): { organizationInternalId: string; amount: number }[] {
  const shares = split.map(({ organizationInternalId, percent }) => {
    const exact = totalCents * percent;
    const amount = Math.floor(exact / 100);
    return { organizationInternalId, amount, remainder: exact - amount * 100 };
  });
  let left = totalCents - shares.reduce((sum, { amount }) => sum + amount, 0);
  const byRemainder = [...shares].sort((a, b) => b.remainder - a.remainder);
  // Fewer cents are left than there are shares, unless the total is too big
  // to count in cents exactly, when the loop would never end
  for (let i = 0; left > 0 && i < byRemainder.length; i++, left--) {
    byRemainder[i].amount++;
  }
  return shares
    .filter(({ amount }) => amount > 0)
    .map(({ organizationInternalId, amount }) => ({
      organizationInternalId,
      amount,
    }));
}

/** A gift as the form asks for it, checked. */
export interface GiftInput {
  delivery: GiftDelivery;
  recipientName: string;
  senderName: string;
  recipientEmail: string | null;
  recipientPhone: string | null;
  message: string | null;
  /** The paper the donor chose, as it is now, for the gift to keep */
  wrapper: GiftWrapper | null;
  locale: Locale;
  sendAt: Date;
  chooser: GiftChooser;
  /** Where the recipient's replies go: the donor's address, from the form */
  replyTo: string | null;
}

type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

/** A phone number as it's kept: digits, with a + in front if it had one. */
export function normalPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  return phone.trim().startsWith("+") ? `+${digits}` : digits;
}

/** A number to call: 7 to 15 digits, with spaces, dashes and brackets. */
export function validatePhone(phone: string): boolean {
  if (!/^\+?[\d\s\-()]+$/.test(phone.trim())) return false;
  const digits = phone.replace(/[^\d]/g, "").length;
  return digits >= 7 && digits <= 15;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * When a gift arrives: now, or on a day in Estonian time, at a whole hour
 * for an email and from the start of the day for a call. Null for a time
 * that's past, more than SCHEDULE_DAYS ahead, or not one at all.
 */
export function giftSendAt(
  when: { date?: unknown; hour?: unknown } | "now",
  delivery: GiftDelivery,
  now: Date,
): Date | null {
  if (when === "now") return now;
  const match = typeof when.date === "string" ? DATE.exec(when.date) : null;
  if (!match) return null;
  const [year, month, day] = [match[1], match[2], match[3]].map(Number);
  const midnight = estonianMidnight(year, month - 1, day);
  // A date like 2026-02-31 rolls over: it isn't one.
  const date = estonianDate(midnight);
  if (date.year !== year || date.month !== month - 1 || date.day !== day) {
    return null;
  }
  let sendAt = midnight;
  if (delivery === "email") {
    const hour = when.hour;
    if (typeof hour !== "number" || !Number.isInteger(hour)) return null;
    if (hour < 0 || hour > 23) return null;
    sendAt = estonianTime(year, month - 1, day, hour);
    if (sendAt.getTime() <= now.getTime()) return null;
  } else {
    // A call can be today until the evening, but not a day that's over.
    const today = estonianDate(now);
    const todayStart = estonianMidnight(today.year, today.month, today.day);
    if (midnight.getTime() < todayStart.getTime()) return null;
    if (
      midnight.getTime() === todayStart.getTime() &&
      estonianHour(now) >= CALL_TODAY_UNTIL_HOUR
    ) {
      return null;
    }
  }
  if (sendAt.getTime() > now.getTime() + SCHEDULE_DAYS * DAY_MS) return null;
  return sendAt;
}

/** A field of a request body as a trimmed string, or "" when it isn't one. */
function text(value: unknown): string {
  // Without NUL characters, which the database refuses
  return typeof value === "string" ? value.replace(/\0/g, "").trim() : "";
}

/**
 * The gift part of a donation request, checked: the form's `gift` object.
 * What isn't for its delivery is dropped: a call has no address, paper or
 * choice for the recipient, an email no number.
 */
export function parseGift(raw: unknown, now: Date): Checked<GiftInput> {
  if (!isRecord(raw)) return { ok: false, reason: "No gift provided" };
  const delivery = GIFT_DELIVERIES.find((d) => d === raw.delivery);
  if (!delivery) return { ok: false, reason: "Invalid gift delivery" };

  const recipientName = text(raw.recipientName);
  if (!recipientName)
    return { ok: false, reason: "No recipient name provided" };
  if (recipientName.length > 128) {
    return { ok: false, reason: "The recipient's name is too long" };
  }

  const senderName = text(raw.senderName);
  if (!senderName) return { ok: false, reason: "No sender name provided" };
  if (senderName.length > 128) {
    return { ok: false, reason: "The sender's name is too long" };
  }

  const message = text(raw.message);
  if (message.length > MESSAGE_MAX_LENGTH[delivery]) {
    return { ok: false, reason: "The message is too long" };
  }

  // A call is on a day: never "now"
  const sendAt = giftSendAt(
    raw.sendNow === true && delivery === "email"
      ? "now"
      : { date: raw.sendDate, hour: raw.sendHour },
    delivery,
    now,
  );
  if (!sendAt) return { ok: false, reason: "Invalid time for the gift" };

  const common = {
    recipientName,
    senderName,
    message: message || null,
    locale: toLocale(raw.locale),
    sendAt,
  };

  if (delivery === "call") {
    const phone = text(raw.recipientPhone);
    if (!validatePhone(phone)) {
      return { ok: false, reason: "Invalid recipient phone number" };
    }
    return {
      ok: true,
      value: {
        ...common,
        delivery,
        recipientEmail: null,
        recipientPhone: normalPhone(phone),
        wrapper: null,
        chooser: "donor",
        replyTo: null,
      },
    };
  }

  const email = text(raw.recipientEmail);
  if (!validateEmail(email)) {
    return { ok: false, reason: "Invalid recipient email" };
  }
  const wrapper = GIFT_WRAPPERS.find(({ id }) => id === raw.wrapper);
  if (!wrapper) return { ok: false, reason: "Invalid wrapping paper" };
  const chooser = GIFT_CHOOSERS.find((c) => c === raw.chooser);
  if (!chooser) return { ok: false, reason: "Invalid gift chooser" };
  return {
    ok: true,
    value: {
      ...common,
      delivery,
      recipientEmail: email,
      recipientPhone: null,
      wrapper,
      chooser,
      replyTo: null,
    },
  };
}

/**
 * Until when a recipient sent their gift at `sentAt` can choose: to the end
 * of the day, in Estonian time, `chooseDays` days later.
 */
export function chooseByFor(sentAt: Date, chooseDays: number): Date {
  const { year, month, day } = estonianDate(sentAt);
  return new Date(
    estonianMidnight(year, month, day + chooseDays + 1).getTime() - 1,
  );
}
