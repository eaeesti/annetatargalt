import type { DonationType } from "./donation-draft";
import type { PaymentForm } from "./payment-return";
import { PLAUSIBLE_EVENTS } from "./plausible-events";

/**
 * Every event the site sends, and what it carries. Umami gets the event with
 * its properties; Plausible gets the names it has always had
 * (plausible-events.ts), since its plan has no properties, and none for the
 * events that came after it.
 *
 * - Names are `thing:action`: the thing on screen and a past-tense verb, both
 *   in kebab-case (`donation:paid`, `faq:expanded`). Names stay few and
 *   stable, so they work as funnel steps.
 * - The page isn't in the name: Umami records the page's address with every
 *   event, and its language with it.
 * - Everything that varies goes in properties: snake_case keys; values are
 *   numbers, booleans or short strings from our own code or the CMS's ids,
 *   never anything a person typed or anything that names them. Amounts are in
 *   euros.
 */
export interface Events {
  // Anywhere
  /** A button with an id in the CMS (its "plausibleEvent" field) */
  "button:clicked": { button: string };
  /** A question with an id in the CMS (its "plausibleEvent" field) */
  "faq:expanded": { question: string };
  "page:not-found": undefined;

  // The donation form
  /**
   * The visitor's first change to it, or Next, once each time it's opened:
   * how many start giving, of those who see it.
   */
  "donation-form:started": { from_link: boolean };
  /**
   * A cause ticked or unticked, named by its fund's internal id (the same in
   * both languages), or support for the platform, as "support"
   */
  "cause:toggled": { cause: string; chosen: boolean };
  /** The window with a cause's charities, opened */
  "charity-picker:opened": { cause: string };
  /** The charities chosen in it, confirmed: how many, and if just the fund */
  "charity-picker:confirmed": {
    cause: string;
    charities: number;
    fund_only: boolean;
  };
  /**
   * The split between the causes and support: one of the split bar's
   * handles let go of after moving it, or the split reset
   */
  "donation-split:changed": { how: "moved" | "reset" };
  /** Its second step, the donor's details */
  "donation-form:step-opened": { step: "info"; type: DonationType };
  /** Back from the details to the first step, any way: a button, the browser's */
  "donation-form:went-back": undefined;
  /**
   * Switched away from or closed, started and not sent (they may yet come
   * back to it): the step it was on, and what that still waited for.
   */
  "donation-form:left": { step: "donation" | "info" } & Unfinished;
  "donation:submitted": {
    type: DonationType;
    /** All of it, support for the platform included */
    amount: number;
    /** One of the amounts the form offers, not one typed in */
    amount_preset: boolean;
    /** Support for the platform's share of the amount, in percent: 0 without it */
    tip_percent: number;
    /** How many causes, and charities in them, it goes to */
    causes: number;
    charities: number;
    /** Every cause to its fund alone, as the form starts them */
    fund_only: boolean;
    /** The split between the causes and support moved from where it starts */
    custom_split: boolean;
    /** One-off donations only */
    payment_method?: "bank" | "card";
    company: boolean;
    dedication: boolean;
    /** The newsletter asked for, where the form offers it */
    newsletter: boolean;
    /** Opened from a link that chose the type or an organization */
    from_link: boolean;
  };
  "donation:failed": { type: DonationType; reason: FailureReason };
  /** A monthly donation saved, and the standing order's details shown */
  "recurring-donation:created": { amount: number };
  /**
   * A one-off donation paid, from either donation form. revenue and currency
   * are what Umami's revenue report reads; revenue is all of it, support for
   * the platform included.
   */
  "donation:paid": {
    revenue: number;
    currency: "EUR";
    /** A gift's donation, from the gift form */
    gift: boolean;
  };
  /**
   * Back from the bank unpaid, as when it was cancelled there, to the form
   * it was made with
   */
  "payment:not-paid": {
    form: PaymentForm;
    /** Still on its way (PENDING), as when the donor left the bank unpaid */
    pending: boolean;
  };

  // The gift form, and the page its recipient opens it on
  /** The visitor's first change to it, once each time it's opened */
  "gift-form:started": undefined;
  /** A step after the first: the donation, then the donor's details */
  "gift-form:step-opened": { step: "donation" | "details" };
  /**
   * Switched away from or closed, started and not sent (they may yet come
   * back to it): the step it was on, and what that still waited for.
   */
  "gift-form:left": { step: "gift" | "donation" | "details" } & Unfinished;
  /** The preview, opened over the form on a narrow screen */
  "gift-preview:opened": undefined;
  "gift:submitted": {
    /** All of it, support for the platform included */
    amount: number;
    delivery: "email" | "call";
    /** Who chooses where it goes */
    chooser: "donor" | "recipient";
    /** Set to arrive later, not as soon as it's paid */
    scheduled: boolean;
    /** The wrapping paper's id, for an email */
    wrapper?: string;
    /** Where it goes if the recipient doesn't choose: the donor's own split */
    own_fallback: boolean;
    /** One of the amounts the form offers, not one typed in */
    amount_preset: boolean;
    payment_method: "bank" | "card";
    company: boolean;
    /** The newsletter asked for, where the form offers it */
    newsletter: boolean;
  };
  "gift:failed": { reason: FailureReason };
  /** Opened by its recipient: who chooses where it goes */
  "gift:opened": { chooser: "donor" | "recipient" };
  /** The recipient's choice of where it goes: how many causes */
  "gift:chosen": { causes: number };

  // The foreign donation form
  "foreign-donation:submitted": { amount: number };
  "foreign-donation:failed": { reason: FailureReason };

  // The contact form
  "contact-form:sent": undefined;

  // The income calculator
  "income:calculated": { adults: number; children: number };
  /** The slider comparing what an amount buys, let go of */
  "income-comparison:changed": { amount: number };
  "income:shared": {
    network: "facebook" | "twitter" | "bluesky" | "threads" | "linkedin";
  };
}

/** "network" when no answer came, "server" when the answer was an error */
type FailureReason = "network" | "server";

/**
 * A step's fields that still hold it up, by their names in analytics, comma
 * separated, or "none": those not given yet, and those given that won't do
 * (utils/unfinished.ts)
 */
type Unfinished = { missing: string; invalid: string };

type EventData = Record<string, string | number | boolean>;

/**
 * What Plausible's manual script takes with an event: the page's address,
 * and what to call once it has been sent
 */
type PlausibleOptions = { u: string; callback?: () => void };

declare global {
  interface Window {
    plausible?: ((eventName: string, options: PlausibleOptions) => void) & {
      q?: [string, PlausibleOptions][];
      /** Set by its script once it runs */
      l?: boolean;
    };
    /** Its track() resolves once the event has been sent */
    umami?: { track: (eventName: string, data?: EventData) => unknown };
  }
}

/** How long trackBeforeLeaving() holds a page up at most */
export const LEAVING_WAIT_MS = 1000;

// Umami's events from before its script ran, each with what to call once
// it's sent
const umamiQueue: [string, EventData | undefined, () => void][] = [];

/** What track() takes after an event's name: its properties, or nothing for events without any */
export type EventArgs<E extends keyof Events> = Events[E] extends undefined
  ? []
  : [Events[E]];

export function track<E extends keyof Events>(name: E, ...args: EventArgs<E>) {
  send(name, args);
}

/**
 * track(), for an event sent just before the site sends the visitor to
 * another one (their bank's): it resolves once the event has gone, or after
 * LEAVING_WAIT_MS, as a page that's being left can lose what it was sending.
 */
export function trackBeforeLeaving<E extends keyof Events>(
  name: E,
  ...args: EventArgs<E>
) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, LEAVING_WAIT_MS);
    send(name, args, () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Sends an event to both, calling onSent once both have sent it */
function send<E extends keyof Events>(
  name: E,
  args: EventArgs<E>,
  onSent?: () => void,
) {
  if (typeof window === "undefined") return;
  const plausibleNames = PLAUSIBLE_EVENTS[name](...args);
  // One for each of Plausible's, and one for Umami's
  let unsent = plausibleNames.length + 1;
  const sentOne = () => {
    unsent -= 1;
    if (unsent === 0) onSent?.();
  };
  for (const old of plausibleNames) {
    sendPlausible(old, onSent && sentOne);
  }

  // Umami's script has no queue, and won't start if window.umami is already
  // there. Deferred scripts run before the page's load event, so what comes
  // earlier waits for that; after it, an Umami that isn't there was blocked
  // or switched off, and the event is dropped.
  const [data] = args;
  const props =
    data &&
    Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined),
    );
  if (window.umami) {
    sendUmami(name, props, sentOne);
  } else if (document.readyState !== "complete") {
    if (umamiQueue.length === 0) {
      window.addEventListener(
        "load",
        () => {
          for (const queued of umamiQueue.splice(0)) sendUmami(...queued);
        },
        { once: true },
      );
    }
    umamiQueue.push([name, props, sentOne]);
  } else {
    sentOne();
  }
}

/** Calls sent once it's sent, or at once if Umami isn't there to send it */
function sendUmami(
  name: string,
  data: EventData | undefined,
  sent: () => void,
) {
  if (!window.umami) {
    sent();
    return;
  }
  Promise.resolve(window.umami.track(name, data)).then(sent, sent);
}

/** Counts a pageview in Plausible. Umami's tracker counts its own. */
export function trackPageview() {
  if (typeof window === "undefined") return;
  sendPlausible("pageview");
}

function sendPlausible(eventName: string, callback?: () => void) {
  // Plausible's script is deferred, so events from a page that has only just
  // loaded (the thank-you page, a 404) can come before it. They wait in the
  // queue it sends when it starts.
  const queue: [string, PlausibleOptions][] = [];
  window.plausible ??= Object.assign(
    (queued: string, options: PlausibleOptions) =>
      void queue.push([queued, options]),
    { q: queue },
  );
  const u = analyticsUrl(location.href);
  window.plausible(eventName, callback ? { u, callback } : { u });
  // After the page's load event, a script that hasn't run was blocked or
  // switched off, and won't call back.
  if (callback && document.readyState === "complete" && !window.plausible.l) {
    callback();
  }
}

/**
 * The address to count a page under: without its query string, which can
 * hold what a visitor typed or a payment's order token (the thank-you page,
 * the income calculator), except the campaign tags analytics read from it.
 * public/js/umami-before-send.js does the same for Umami's tracker, which runs
 * before this code has loaded.
 */
export function analyticsUrl(href: string) {
  const url = new URL(href);
  const kept = new URLSearchParams();
  url.searchParams.forEach((value, key) => {
    if (key.startsWith("utm_") || key === "ref") kept.append(key, value);
  });
  url.search = kept.toString();
  url.hash = "";
  return url.toString();
}
