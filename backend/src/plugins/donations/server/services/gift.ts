/**
 * Donations given as presents: made with the donation (see
 * DonationService.createDonation), sent when they're due, and, when it's
 * theirs to choose, the recipient's choice of where the money goes, or the
 * default split once their time has run out.
 */
import type { Core } from "@strapi/strapi";
import {
  donationsRepository,
  donorsRepository,
  giftsRepository,
} from "../../../../db/repositories";
import type { Gift } from "../../../../db/schema";
import {
  emailSender,
  emailSummary,
  emailTokenSecret,
  findEmailConfig,
  inLocale,
  logoOf,
  sendEmail,
  sendFailure,
  taxNote,
  teamAddresses,
  unsubscribeHeaders,
} from "../../../../emails";
import { emailService } from "../../../../strapi-internals";
import {
  CALL_TODAY_UNTIL_HOUR,
  DONE_KEPT_MS,
  MESSAGE_MAX_LENGTH,
  REMIND_BEFORE_MS,
  SCHEDULE_DAYS,
  UNPAID_KEPT_MS,
  chooseByFor,
  giftSettings,
  parseGift,
  splitByPercent,
  type GiftInput,
  type GiftSettings,
} from "../../../../utils/gift";
import { BOX_VERSION, giftBox, giftEmail } from "../../../../utils/gift-email";
import {
  GIFT_WRAPPERS,
  giftWrapper,
  wrapperKey,
  type GiftWrapper,
} from "../../../../utils/gift-wrappers";
import { toLocale, type Locale } from "../../../../utils/locale";
import { formatAmount, withCurrency } from "../../../../utils/money";
import { isRecord } from "../../../../utils/narrow";
import { idFromSignedToken, signedIdToken } from "../../../../utils/signed-id";
import { format, sanitize, textIntoParagraphs } from "../../../../utils/string";
import { describeError } from "../../../../utils/describe-error";
import { validateAmount } from "../../../../utils/donation";
import { TIME_ZONE, estonianHour } from "../../../../utils/estonian-time";

/** How long a recipient has to choose when the settings don't say. */
const FALLBACK_CHOOSE_DAYS = 7;

/**
 * The most emails one go sends: the rest wait for the next, a minute on,
 * so that a go is never long.
 */
const MAX_SENDS_PER_GO = 100;

/** The hours reminders go out in, in Estonian time: not in the night. */
const REMIND_FROM_HOUR = 9;
const REMIND_UNTIL_HOUR = 21;

/** How long a reminder the mail server didn't take waits to be tried again. */
const REMIND_RETRY_MS = 15 * 60 * 1000;

/**
 * What the preview has places for, which the site fills in as the donor
 * types (see its GiftPreview): each marked as a span with its name.
 */
const PREVIEW_FIELDS = [
  "recipientName",
  "senderName",
  "message",
  "amount",
] as const;
const marker = (field: (typeof PREVIEW_FIELDS)[number]) => `@@${field}@@`;

/** Why an email whose process stopped while sending it wasn't sent. */
const STOPPED = "Its sending stopped before it said how it went";

/** What a gift link's token is signed for. */
const PURPOSE = "gift";

type Split = { organizationInternalId: string; amount: number }[];

/**
 * What went wrong (describeError): without an email address, which is kept
 * no longer than the gift needs it, nor, from the database, the personal
 * data a query was given.
 */
const describe = describeError;

/**
 * A text of an email config, or of the Estonian one when it has none: a
 * gift in a language whose texts aren't written yet doesn't go out blank.
 */
function textOf<T>(
  config: T,
  estonian: T | null | undefined,
  field: keyof T,
): string | null {
  const own = config[field];
  if (typeof own === "string" && own.trim()) return own;
  const fallback = estonian?.[field];
  return typeof fallback === "string" ? fallback : null;
}

/**
 * Whether an email that wasn't sent may go on a later try: unless the mail
 * server refused its address. One that may have gone already is tried
 * again too, as the campaigns' emails aren't: a recipient who gets a gift
 * twice is better off than one who never hears of it.
 */
function mayGoLater(error: unknown): boolean {
  return sendFailure(error) !== "refused";
}

/**
 * "24.12.2026" or "24 December", in Estonian time: numbers in Estonian,
 * where a month's name would have to be inflected to fit the sentence.
 */
function dayOf(instant: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "et-EE", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: locale === "en" ? "long" : "2-digit",
    ...(locale === "en" ? {} : { year: "numeric" }),
  }).format(instant);
}

/** "09:00", in Estonian time. */
function timeOf(instant: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

/**
 * What a gift's lines to its donor are written with: who it's for, when it
 * goes, and how long they have to choose.
 */
function lineValues(
  gift: Gift,
  global: Parameters<typeof giftSettings>[0] | null | undefined,
  locale: Locale,
) {
  return {
    recipientName: gift.recipientName,
    date: dayOf(gift.sendAt, locale),
    time: timeOf(gift.sendAt),
    // As giftMessage gives them: the settings aren't translated
    chooseDays: String(
      (global && giftSettings(global)?.chooseDays) ?? FALLBACK_CHOOSE_DAYS,
    ),
  };
}

/**
 * When a gift reaches its recipient, as its donor's receipt says it, and the
 * page they return to after paying: by email now or later, or by our call.
 */
function deliveryLine(
  gift: Gift,
  emailConfig: NonNullable<Awaited<ReturnType<typeof findEmailConfig>>>,
  estonian: Awaited<ReturnType<typeof findEmailConfig>>,
  values: Record<string, string>,
): string {
  // Whether the donor sent it now: its time had come when it was made, by
  // the same clock (see create). Said so whenever it's read.
  const sentNow = gift.sendAt.getTime() <= gift.createdAt.getTime();
  return format(
    textOf(
      emailConfig,
      estonian,
      gift.delivery === "call"
        ? "giftDeliveryCallText"
        : sentNow
          ? "giftDeliveryNowText"
          : "giftDeliveryLaterText",
    ) ?? "",
    values,
  );
}

/** What the site's recipient page and the preview are told about a gift. */
export interface GiftView {
  recipientName: string;
  /** Who it's from, in the donor's words */
  senderName: string;
  message: string | null;
  /** In cents */
  amount: number;
  locale: Locale;
  wrapper: GiftWrapper;
  chooser: "donor" | "recipient";
  /** Whether the recipient can still choose */
  choosing: boolean;
  chooseBy: string | null;
  chosenBy: string | null;
  split: { organizationInternalId: string; title: string; amount: number }[];
}

export default ({ strapi }: { strapi: Core.Strapi }) => {
  async function readGlobal(locale: Locale = "et") {
    return inLocale(locale, (l) =>
      strapi.documents("api::global.global").findFirst({
        locale: l,
        populate: {
          giftDefaultSplit: true,
          navbar: { populate: { logo: { populate: ["file"] } } },
        },
      }),
    );
  }

  /** The site's gift settings; null until they're all set in Strapi. */
  async function settings(): Promise<GiftSettings | null> {
    const global = await readGlobal();
    return global ? giftSettings(global) : null;
  }

  /**
   * The organizations' names in a language, as the site shows them, or as
   * their draft for one taken off it since, unless `published` only.
   */
  async function titles(
    ids: string[],
    locale: Locale,
    { published = false }: { published?: boolean } = {},
  ): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    const statuses = published
      ? (["published"] as const)
      : (["published", "draft"] as const);
    for (const status of statuses) {
      for (const l of locale === "et" ? (["et"] as const) : [locale, "et"]) {
        const missing = ids.filter((id) => !found.has(id));
        if (missing.length === 0) return found;
        const organizations = await strapi
          .documents("api::organization.organization")
          .findMany({
            locale: l,
            status,
            filters: { internalId: { $in: missing } },
            fields: ["title", "internalId"],
            limit: missing.length * 4,
          });
        for (const { internalId, title } of organizations) {
          if (internalId && title && !found.has(internalId)) {
            found.set(internalId, title);
          }
        }
      }
    }
    return found;
  }

  async function withTitles(
    split: Split,
    locale: Locale,
    options: { published?: boolean } = {},
  ) {
    const names = await titles(
      split.map(({ organizationInternalId }) => organizationInternalId),
      locale,
      options,
    );
    return split.map((share) => ({
      ...share,
      title:
        names.get(share.organizationInternalId) ?? share.organizationInternalId,
    }));
  }

  /** Where the wrapped box's picture is: the site draws the paper as its
   * drawing numbered BOX_VERSION. */
  function boxUrl(wrapper: GiftWrapper): string {
    return `${process.env.FRONTEND_URL}/api/gift/box/${BOX_VERSION}/${wrapperKey(wrapper)}`;
  }

  /** The link to a gift's page, in its language; see the site's /api/gift. */
  function giftUrl(giftId: number, locale: Locale): string {
    const token = signedIdToken(PURPOSE, giftId, emailTokenSecret(strapi));
    return `${process.env.FRONTEND_URL}/api/gift?${new URLSearchParams({ locale })}#${new URLSearchParams({ gift: token })}`;
  }

  function money(
    cents: number,
    currency: string | null | undefined,
    l: Locale,
  ) {
    return withCurrency(formatAmount(cents / 100, l), currency, l);
  }

  /**
   * A gift's email to its recipient, or the reminder to choose: the content
   * on its paper, from the email config's texts in the gift's language.
   */
  async function recipientEmail(
    kind: "gift" | "reminder",
    gift: {
      id: number | null;
      recipientName: string;
      senderName: string;
      message: string | null;
      wrapper: GiftWrapper | null;
      locale: Locale;
      chooser: "donor" | "recipient";
      chooseBy: Date | null;
    },
    donation: { amount: number; split: Split },
    {
      amountText,
      published,
    }: { amountText?: string; published?: boolean } = {},
  ) {
    const { locale } = gift;
    const emailConfig = await findEmailConfig(strapi, locale);
    if (!emailConfig) throw new Error("Email config not found");
    const estonian =
      locale === "et" ? null : await findEmailConfig(strapi, "et");
    const field = (name: keyof typeof emailConfig) =>
      textOf(emailConfig, estonian, name);
    const global = await readGlobal(locale);
    const values = {
      recipientName: gift.recipientName,
      donorName: gift.senderName,
      amount: amountText ?? money(donation.amount, global?.currency, locale),
      date: gift.chooseBy ? dayOf(gift.chooseBy, locale) : "",
    };
    const text = (template: string | null | undefined) =>
      format(template ?? "", values).trim();
    const choosing = gift.chooser === "recipient";
    const button = choosing
      ? {
          text: text(field("giftOpenButton")),
          url: gift.id ? giftUrl(gift.id, locale) : "#",
        }
      : null;
    const split = choosing
      ? []
      : await withTitles(donation.split, locale, { published });

    const subject = text(
      field(kind === "gift" ? "giftSubject" : "giftReminderSubject"),
    );
    const heading = text(field("giftHeading"));
    const paragraph = text(
      field(
        kind === "reminder"
          ? "giftReminderText"
          : choosing
            ? "giftOpenText"
            : "giftText",
      ),
    );
    // Without these, in its language or in Estonian, it would say nothing:
    // it isn't made, and the scheduler tries it again later, telling the
    // team in the end (putBack)
    if (!subject || !heading || !paragraph || (button && !button.text)) {
      throw new Error(
        kind === "gift"
          ? "The gift email's texts aren't written"
          : "The reminder's texts aren't written",
      );
    }
    const wrapper = gift.wrapper ?? giftWrapper(null);
    const { html, text: plain } = giftEmail({
      locale,
      wrapper,
      boxUrl: boxUrl(wrapper),
      logo: logoOf(global),
      footer: emailConfig.footerText?.trim() || null,
      heading,
      paragraphs: [paragraph],
      // When it's theirs to choose, the message waits for them on the page,
      // in the opened gift.
      message:
        gift.message && !choosing
          ? { text: gift.message, from: gift.senderName }
          : null,
      summary: split.length
        ? {
            title: text(field("giftSummaryTitle")),
            lines: split.map(({ title, amount }) => ({
              name: title,
              amount: money(amount, global?.currency, locale),
            })),
          }
        : null,
      button,
      about: text(field("giftAboutText")) || null,
    });
    return {
      subject,
      html,
      text: plain,
      from: emailSender(strapi, emailConfig),
    };
  }

  /** A donation's gift-related facts: how much it is, and its split. */
  async function donationFacts(donationId: number) {
    const donation =
      await donationsRepository.findByIdWithRelations(donationId);
    if (!donation) throw new Error(`Donation ${donationId} not found`);
    return {
      donation,
      split: donation.organizationDonations.map(
        ({ organizationInternalId, amount }) => ({
          organizationInternalId,
          amount,
        }),
      ),
    };
  }

  /**
   * Tells the team, at the contact form's addresses, of something to see
   * to: no names, numbers or addresses, which are in the admin panel.
   * "told" when one of them at least got it, as there's no telling the
   * others again without telling it twice; "nobody" without addresses;
   * "failed" when none did, which is logged.
   */
  async function tellTeam(
    subject: string,
    lines: string[],
  ): Promise<"told" | "nobody" | "failed"> {
    let emailConfig;
    try {
      emailConfig = await findEmailConfig(strapi, "et");
    } catch (error) {
      strapi.log.error(`The team wasn't told "${subject}": ${describe(error)}`);
      return "failed";
    }
    const recipients = emailConfig ? teamAddresses(emailConfig) : [];
    if (!emailConfig || recipients.length === 0) {
      strapi.log.warn(`Nobody to tell: ${subject}`);
      return "nobody";
    }
    const text = lines.join("\n\n");
    let told = false;
    for (const to of recipients) {
      try {
        await emailService(strapi).send({
          to,
          from: emailSender(strapi, emailConfig),
          subject,
          text,
          html: textIntoParagraphs(sanitize(text)),
          headers: unsubscribeHeaders(strapi, "et", null),
        });
        told = true;
      } catch (error) {
        strapi.log.error(
          `The team wasn't told "${subject}" at one of its addresses: ${describe(error)}`,
        );
      }
    }
    return told ? "told" : "failed";
  }

  /** A gift whose email won't go out: the team is told, to tell its donor. */
  async function failed(gift: Gift, reason: string) {
    await tellTeam(
      `A gift's email couldn't be sent: donation #${gift.donationId}`,
      [
        `The email of the gift given with donation #${gift.donationId} couldn't be sent, and won't be: ${reason}`,
        gift.chooser === "recipient"
          ? "Its recipient can't choose where it goes, so it keeps the split it was given with. Its donor doesn't know: you may want to tell them."
          : "Its donor doesn't know: you may want to tell them.",
        "The gift is on the donation's page in the admin panel.",
      ],
    );
  }

  /**
   * A gift's email to its recipient, ready for the mail server, and until
   * when they can choose if it goes now.
   */
  async function giftMessage(gift: Gift, to: string, now: Date) {
    const { donation, split } = await donationFacts(gift.donationId);
    // Settings taken out of Strapi since the gift was made don't leave it
    // waiting for a choice for ever, off every transfer.
    const chooseDays = (await settings())?.chooseDays ?? FALLBACK_CHOOSE_DAYS;
    const chooseBy =
      gift.chooser === "recipient" ? chooseByFor(now, chooseDays) : null;
    const email = await recipientEmail(
      "gift",
      {
        ...gift,
        locale: toLocale(gift.locale),
        chooser: gift.chooser === "recipient" ? "recipient" : "donor",
        chooseBy,
      },
      { amount: donation.amount, split },
    );
    return {
      chooseBy,
      message: {
        to,
        from: email.from,
        replyTo: gift.replyTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: unsubscribeHeaders(strapi, toLocale(gift.locale), null),
      },
    };
  }

  /**
   * Send a gift's email that this process has taken (claimDue). Whatever
   * goes wrong before the mail server has it puts it back for a later go,
   * as does any answer from the server but its refusing the address. The
   * team is told of one that fails for good, unless another process took
   * it meanwhile, whose to say how it went.
   */
  async function sendClaimed(gift: Gift, now: Date) {
    if (!gift.recipientEmail) {
      if (await giftsRepository.markFailed(gift, now, "No address")) {
        await failed(gift, "No address");
      }
      return;
    }
    let ready;
    try {
      ready = await giftMessage(gift, gift.recipientEmail, now);
    } catch (error) {
      strapi.log.error(
        `Gift ${gift.id}'s email couldn't be made: ${describe(error)}`,
      );
      if (await giftsRepository.putBack(gift, now, describe(error))) {
        await failed(gift, describe(error));
      }
      return;
    }
    try {
      await emailService(strapi).send(ready.message);
    } catch (error) {
      const reason = describe(error);
      strapi.log.error(`Gift ${gift.id}'s email wasn't sent: ${reason}`);
      const failedForGood = mayGoLater(error)
        ? await giftsRepository.putBack(gift, now, reason)
        : await giftsRepository.markFailed(gift, now, reason);
      if (failedForGood) await failed(gift, reason);
      return;
    }
    await giftsRepository.markSent(gift, now, ready.chooseBy);
  }

  /**
   * Remind a recipient whose time to choose runs out soon, taken to remind
   * (claimReminder): their last email from us, so their address is
   * forgotten after it. One that couldn't be made, or the mail server
   * didn't take or may not have, is tried again a while later, while
   * there's time.
   */
  async function remind(claimed: Gift, now: Date) {
    // As it is now: chosen since it was taken, it needs no reminder
    const gift = await giftsRepository.findById(claimed.id);
    if (!gift?.recipientEmail || gift.chosenAt) return;
    const later = new Date(now.getTime() + REMIND_RETRY_MS);
    let email;
    try {
      const facts = await donationFacts(gift.donationId);
      email = await recipientEmail(
        "reminder",
        { ...gift, locale: toLocale(gift.locale), chooser: "recipient" },
        { amount: facts.donation.amount, split: facts.split },
      );
    } catch (error) {
      await giftsRepository.unclaimReminder(gift.id, later);
      throw new Error(describe(error));
    }
    try {
      await emailService(strapi).send({
        to: gift.recipientEmail,
        from: email.from,
        replyTo: gift.replyTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: unsubscribeHeaders(strapi, toLocale(gift.locale), null),
      });
    } catch (error) {
      if (mayGoLater(error)) {
        await giftsRepository.unclaimReminder(gift.id, later);
        throw new Error(describe(error));
      }
      await giftsRepository.forgetAddress(gift.id, now);
      throw new Error(describe(error));
    }
    await giftsRepository.forgetAddress(gift.id, now);
  }

  /** The values the donor's emails about a gift are written with. */
  async function donorEmailData(
    gift: Gift,
    facts: Awaited<ReturnType<typeof donationFacts>>,
    donor: {
      firstName: string | null;
      lastName: string | null;
      idCode: string | null;
    },
    emailConfig: NonNullable<Awaited<ReturnType<typeof findEmailConfig>>>,
    estonian: Awaited<ReturnType<typeof findEmailConfig>>,
    locale: Locale,
  ) {
    const global = await readGlobal(locale);
    const currency = global?.currency;
    const split = await withTitles(facts.split, locale);
    // As the donation's own receipt has it
    const summary = emailSummary(
      split.map(({ title, amount }) => ({ organization: { title }, amount })),
      currency,
      locale,
    );
    const values = lineValues(gift, global, locale);
    const delivery = deliveryLine(gift, emailConfig, estonian, values);
    const choice =
      gift.chooser === "recipient"
        ? format(textOf(emailConfig, estonian, "giftChoiceText") ?? "", values)
        : "";
    // The split with its title, unless the recipient may still change it:
    // then the receipt doesn't show one
    const splitTitle =
      textOf(emailConfig, estonian, "giftSummaryTitle")?.trim() ?? "";
    // Nor without lines, as a split with nothing in it
    const open = (gift.chooser === "recipient" && !gift.chosenAt) || !summary;
    const shownSplit = open
      ? ""
      : [splitTitle, summary].filter(Boolean).join("\n");
    const shownSplitHtml = open
      ? ""
      : `${splitTitle ? `<p>${sanitize(splitTitle)}</p>\n\n` : ""}<pre>${sanitize(summary)}</pre>`;
    const firstName = donor.firstName ?? "";
    const lastName = donor.lastName ?? "";
    return {
      firstName,
      firstNameHtml: sanitize(firstName),
      lastName,
      lastNameHtml: sanitize(lastName),
      recipientName: gift.recipientName,
      recipientNameHtml: sanitize(gift.recipientName),
      amount: formatAmount(facts.donation.amount / 100, locale),
      currency,
      summary,
      summaryHtml: textIntoParagraphs(sanitize(summary)),
      split: shownSplit,
      splitHtml: shownSplitHtml,
      delivery,
      deliveryHtml: sanitize(delivery),
      choice,
      choiceHtml: sanitize(choice),
      ...taxNote(
        {
          taxNoteText: textOf(emailConfig, estonian, "taxNoteText"),
          companyTaxNoteText: textOf(
            emailConfig,
            estonian,
            "companyTaxNoteText",
          ),
        },
        donor.idCode,
        facts.donation,
      ),
    };
  }

  /**
   * An email to the donor about their gift, from one of the email config's
   * templates: the receipt, or where it went once it was settled. False
   * when the config has no such template, as on a site without gifts.
   */
  async function emailDonor(
    gift: Gift,
    kind: "Confirmation" | "Chosen" | "Defaulted",
    known?: Awaited<ReturnType<typeof donationFacts>>,
  ): Promise<boolean> {
    const facts = known ?? (await donationFacts(gift.donationId));
    const donor = facts.donation.donorId
      ? await donorsRepository.findById(facts.donation.donorId)
      : undefined;
    if (!donor?.email) return false;
    const locale = toLocale(facts.donation.locale);
    const emailConfig = await findEmailConfig(strapi, locale);
    if (!emailConfig) throw new Error("Email config not found");
    const estonian =
      locale === "et" ? null : await findEmailConfig(strapi, "et");
    const template = {
      subject: textOf(emailConfig, estonian, `gift${kind}Subject`),
      text: textOf(emailConfig, estonian, `gift${kind}Text`),
      html: textOf(emailConfig, estonian, `gift${kind}Html`),
    };
    if (!template.subject || !(template.text || template.html)) return false;
    await sendEmail(strapi, {
      recipient: {
        to: donor.email,
        replyTo: emailConfig.confirmationReplyTo,
      },
      template,
      data: await donorEmailData(
        gift,
        facts,
        donor,
        emailConfig,
        estonian,
        locale,
      ),
      locale,
      emailConfig,
      donorId: donor.id,
    });
    return true;
  }

  /** Do something with a gift, logging a failure instead of stopping. */
  async function logged(
    gift: Gift,
    what: string,
    run: (gift: Gift) => Promise<unknown>,
  ) {
    try {
      await run(gift);
    } catch (error) {
      strapi.log.error(`Gift ${gift.id}: ${what} failed: ${describe(error)}`);
    }
  }

  /** The gift a link's token is for, if it's one of ours and paid for. */
  async function giftOfToken(token: unknown) {
    const id = idFromSignedToken(PURPOSE, token, emailTokenSecret(strapi));
    if (!id) return null;
    const gift = await giftsRepository.findById(id);
    if (!gift) return null;
    const facts = await donationFacts(gift.donationId);
    return facts.donation.finalized ? { gift, facts } : null;
  }

  async function viewOf(
    gift: Gift,
    facts: Awaited<ReturnType<typeof donationFacts>>,
    now: Date,
  ): Promise<GiftView> {
    const locale = toLocale(gift.locale);
    const choosing =
      gift.chooser === "recipient" &&
      !gift.chosenAt &&
      !!gift.chooseBy &&
      gift.chooseBy.getTime() > now.getTime();
    return {
      recipientName: gift.recipientName,
      senderName: gift.senderName,
      message: gift.message,
      amount: facts.donation.amount,
      locale,
      wrapper: gift.wrapper ?? giftWrapper(null),
      chooser: gift.chooser === "recipient" ? "recipient" : "donor",
      choosing,
      chooseBy: gift.chooseBy?.toISOString() ?? null,
      chosenBy: gift.chosenBy,
      split: await withTitles(facts.split, locale),
    };
  }

  return {
    settings,

    /**
     * What the gift form offers and allows, which it doesn't keep itself,
     * and what the site draws for emails: the box's picture in each paper
     * by its key (wrapperKey), the papers offered first, in their order,
     * then those only gifts already made have, and the colours of bows
     * (all their ribbons), which emails sent before the box was one
     * picture show.
     */
    async options() {
      const papers = [
        ...GIFT_WRAPPERS,
        ...(await giftsRepository.findWrappers()),
      ];
      // The first with a key: an offered paper, not a kept copy of it
      const boxes = new Map<string, GiftWrapper>();
      for (const wrapper of papers) {
        const key = wrapperKey(wrapper);
        if (!boxes.has(key)) boxes.set(key, wrapper);
      }
      const ribbons = new Set(papers.map(({ ribbon }) => ribbon));
      return {
        wrappers: GIFT_WRAPPERS,
        boxes: [...boxes].map(([key, wrapper]) => ({ key, wrapper })),
        ribbons: [...ribbons],
        messageMaxLength: MESSAGE_MAX_LENGTH,
        scheduleDays: SCHEDULE_DAYS,
        callTodayUntilHour: CALL_TODAY_UNTIL_HOUR,
      };
    },

    /**
     * When a gift reaches its recipient, as its donor's receipt says it, for
     * the page they return to after paying: in the donation's language.
     * Empty on a site without the receipt's texts, and once the gift's
     * names are forgotten.
     */
    async delivery(gift: Gift, language: string): Promise<string> {
      if (gift.forgottenAt) return "";
      const locale = toLocale(language);
      const emailConfig = await findEmailConfig(strapi, locale);
      if (!emailConfig) return "";
      const estonian =
        locale === "et" ? null : await findEmailConfig(strapi, "et");
      return deliveryLine(
        gift,
        emailConfig,
        estonian,
        lineValues(gift, await readGlobal(locale), locale),
      );
    },

    /**
     * A donation request's gift, checked, with the split the donation is
     * made with: the donor's own, which is the one it keeps when the
     * recipient chooses and doesn't, or, without one, the default split.
     * Throws, with what's wrong, as validateDonation refuses.
     */
    async prepare(
      donation: {
        type?: unknown;
        amount?: unknown;
        email?: unknown;
        gift?: unknown;
      },
      amounts: unknown,
      now = new Date(),
    ): Promise<{ gift: GiftInput; amounts: unknown }> {
      if (donation.type !== "onetime") {
        throw new Error("A gift is a one-off donation");
      }
      const giftSettingsNow = await settings();
      if (!giftSettingsNow) throw new Error("Gifts aren't set up");
      const parsed = parseGift(donation.gift, now);
      if (!parsed.ok) throw new Error(parsed.reason);
      const amount = typeof donation.amount === "number" ? donation.amount : 0;
      // Checked here too, before it's split: validateDonation comes after
      if (!validateAmount(amount)) throw new Error("Invalid amount");
      if (amount < giftSettingsNow.minimumCents) {
        throw new Error("The gift is smaller than the smallest gift");
      }
      // Replies to an email go to the address the donor typed: one on file,
      // for a donor found by their ID code, may not be theirs to give. A
      // call has nobody to reply.
      const replyTo =
        parsed.value.delivery === "email" && typeof donation.email === "string"
          ? donation.email.trim()
          : "";
      return {
        gift: { ...parsed.value, replyTo: replyTo || null },
        amounts:
          parsed.value.chooser === "recipient" &&
          !(Array.isArray(amounts) && amounts.length > 0)
            ? splitByPercent(amount, giftSettingsNow.defaultSplit)
            : amounts,
      };
    },

    async create(donationId: number, gift: GiftInput) {
      // Made by the clock its time was set by, as deliveryLine compares them
      return giftsRepository.create({
        donationId,
        ...gift,
        createdAt: new Date(),
      });
    },

    /**
     * A gift's donation is paid: the donor's receipt for it, false when
     * there's no template for one (the usual receipt then goes instead),
     * and its email if it's due already.
     */
    async afterPaid(donationId: number): Promise<boolean> {
      const gift = await giftsRepository.findByDonationId(donationId);
      if (!gift) return false;
      // Paid after it was given up on, and what's personal in it deleted:
      // a donation like any other, with the usual receipt
      if (gift.forgottenAt) {
        await tellTeam(
          `A gift was paid for after it was given up on: donation #${gift.donationId}`,
          [
            `The gift given with donation #${gift.donationId} was paid for only after its recipient, message and how to reach them were deleted, as for a payment that didn't come. It wasn't sent: the donation is one like any other.`,
            "Its donor doesn't know: you may want to tell them.",
          ],
        );
        return false;
      }
      let receipt = false;
      try {
        receipt = await emailDonor(gift, "Confirmation");
      } catch (error) {
        strapi.log.error(
          `Gift ${gift.id}'s receipt wasn't sent: ${describe(error)}`,
        );
      }
      // Sent now if it's due, or by the scheduler within a minute: the
      // receipt went already, so a failure here doesn't have the usual one
      // go as well
      const now = new Date();
      try {
        const due = await giftsRepository.claimDue(now, { giftId: gift.id });
        if (due)
          await logged(due, "sending", (claimed) => sendClaimed(claimed, now));
      } catch (error) {
        strapi.log.error(
          `Gift ${gift.id} wasn't sent when paid for: ${describe(error)}`,
        );
      }
      return receipt;
    },

    /**
     * What's due, every minute: emails whose time has come, reminders to
     * choose in the daytime, and the default split for those whose time ran
     * out. `stopping` says when the process is shutting down: it stops
     * between emails. Each is taken one at a time, so a process that stops
     * has at most the one it's sending taken (see findStaleEmails), and at the
     * time it's taken, not when the go began: one taken late in a long go
     * doesn't look stale to another process, nor wait less to be tried
     * again.
     */
    async tick(now = new Date(), stopping: () => boolean = () => false) {
      // What a process that stopped left taken: an email counts as a try
      // that failed, and a reminder goes back as it was.
      for (const stale of await giftsRepository.findStaleEmails(now)) {
        await logged(stale, "putting it back", async (taken) => {
          if (await giftsRepository.putBack(taken, now, STOPPED)) {
            await failed(taken, STOPPED);
          }
        });
      }
      await giftsRepository.releaseStaleReminders(now);

      for (let sent = 0; sent < MAX_SENDS_PER_GO && !stopping(); sent++) {
        const at = new Date();
        const gift = await giftsRepository.claimDue(at);
        if (!gift) break;
        await logged(gift, "sending", (claimed) => sendClaimed(claimed, at));
      }
      if (stopping()) return;

      const hour = estonianHour(now);
      if (hour >= REMIND_FROM_HOUR && hour < REMIND_UNTIL_HOUR) {
        for (let sent = 0; sent < MAX_SENDS_PER_GO && !stopping(); sent++) {
          const at = new Date();
          const gift = await giftsRepository.claimReminder(
            at,
            REMIND_BEFORE_MS,
          );
          if (!gift) break;
          await logged(gift, "the reminder", (claimed) => remind(claimed, at));
        }
        if (stopping()) return;

        // The team is told in the morning of the day calls are to be made
        await giftsRepository.tellOfCalls(now, async (count) => {
          const told = await tellTeam(`Calls to make today: ${count}`, [
            count === 1
              ? "A gift's call is to be made today."
              : `${count} gifts' calls are to be made today.`,
            "Who to call, and what to say, are on the Calls page of the admin panel.",
          ]);
          return told !== "failed";
        });

        // A recipient whose time ran out at midnight: settled now, with
        // its donor told, not in the night. An email that doesn't go isn't
        // tried again: the gift is settled all the same.
        for (let told = 0; told < MAX_SENDS_PER_GO && !stopping(); told++) {
          const gift = await giftsRepository.settleExpired(new Date());
          if (!gift) break;
          await logged(gift, "telling its donor", (settled) =>
            emailDonor(settled, "Defaulted"),
          );
        }
        if (stopping()) return;
      }

      await giftsRepository.forgetUnpaid(now, UNPAID_KEPT_MS);
      await giftsRepository.forgetDone(now, DONE_KEPT_MS);
    },

    /**
     * A gift for its page, by its link's token: null for no such gift, and
     * "gone" for one whose names and message were deleted (forgetDone).
     */
    async open(
      token: unknown,
      now = new Date(),
    ): Promise<GiftView | "gone" | null> {
      const found = await giftOfToken(token);
      if (!found) return null;
      if (found.gift.forgottenAt) return "gone";
      return viewOf(found.gift, found.facts, now);
    },

    /**
     * The recipient's choice of where the gift goes, checked as a
     * donation's split is: the gift as it is now, null for no such gift,
     * or false when the choice can't be made (any more).
     */
    async choose(
      token: unknown,
      amounts: unknown,
      now = new Date(),
    ): Promise<GiftView | null | false> {
      const found = await giftOfToken(token);
      if (!found) return null;
      const split: Split = Array.isArray(amounts)
        ? amounts.filter(isRecord).map((a) => ({
            organizationInternalId: String(a.organizationInternalId ?? ""),
            amount: Number(a.amount),
          }))
        : [];
      const valid = await strapi
        .plugin("donations")
        .service("donation")
        .validateOrganizationAmounts(split, found.facts.donation.amount);
      if (!valid.valid) return false;
      const chosen = await giftsRepository.choose(found.gift.id, now, split);
      if (!chosen) return false;
      const gift = await giftsRepository.findById(found.gift.id);
      if (!gift) return null;
      // With the split chosen, for both the donor's email and the page
      const facts = await donationFacts(gift.donationId);
      try {
        await emailDonor(gift, "Chosen", facts);
      } catch (error) {
        strapi.log.error(
          `Gift ${gift.id}'s email to its donor wasn't sent: ${describe(error)}`,
        );
      }
      return viewOf(gift, facts, now);
    },

    /**
     * The gift's email as the form has it so far, for its preview: nothing
     * is checked or sent, and what's missing is left empty.
     */
    async preview(body: unknown) {
      const input = isRecord(body) ? body : {};
      const gift = isRecord(input.gift) ? input.gift : {};
      const str = (value: unknown, max: number) =>
        typeof value === "string" ? value.trim().slice(0, max) : "";
      const chooser = gift.chooser === "recipient" ? "recipient" : "donor";
      // Only an email where the donor chooses shows the split.
      const split: Split =
        chooser === "recipient"
          ? []
          : Array.isArray(input.amounts)
            ? input.amounts
                .filter(isRecord)
                .slice(0, 50)
                .map((a) => ({
                  organizationInternalId: str(a.organizationInternalId, 64),
                  amount: Number(a.amount) || 0,
                }))
                .filter(({ amount: a }) => a > 0)
            : [];
      const wrapper = giftWrapper(str(gift.wrapper, 32));
      // What the donor types goes in as they type, without asking again:
      // the email has places marked for it, the amount's too.
      const email = await recipientEmail(
        "gift",
        {
          id: null,
          recipientName: marker("recipientName"),
          senderName: marker("senderName"),
          message: marker("message"),
          wrapper,
          locale: toLocale(gift.locale),
          chooser,
          chooseBy: null,
        },
        { amount: 0, split },
        // Names only of what the site shows: anyone can ask for a preview.
        { amountText: marker("amount"), published: true },
      );
      let html = email.html;
      for (const field of PREVIEW_FIELDS) {
        html = html
          .split(marker(field))
          .join(
            `<span data-preview="${field}"${field === "message" ? ' style="white-space: pre-line;"' : ""}></span>`,
          );
      }
      // The paper too, which the donor may switch between at once: its box
      // is marked, with which paper it is, and every paper's comes with it
      // when asked for, the first time; they're the same every time after
      const box = giftBox(wrapper, boxUrl(wrapper));
      html = html
        .split(box)
        .join(
          `<div data-preview="box" data-paper="${wrapper.id}">${box}</div>`,
        );
      if (input.boxes !== true) return { html };
      const boxes = Object.fromEntries(
        GIFT_WRAPPERS.map((paper) => [paper.id, giftBox(paper, boxUrl(paper))]),
      );
      return { html, boxes };
    },

    /**
     * The calls to make, for the admin panel: the organizations named in
     * each call's language, as the caller reads them out.
     */
    async callsToMake() {
      const calls = await giftsRepository.findCallsToMake();
      const names = new Map<Locale, Map<string, string>>();
      for (const locale of new Set(
        calls.map((call) => toLocale(call.locale)),
      )) {
        const ids = calls
          .filter((call) => toLocale(call.locale) === locale)
          .flatMap((call) =>
            call.donation.organizationDonations.map(
              (od) => od.organizationInternalId,
            ),
          );
        names.set(locale, await titles([...new Set(ids)], locale));
      }
      return calls.map((call) => ({
        id: call.id,
        day: call.sendAt.toISOString(),
        recipientName: call.recipientName,
        senderName: call.senderName,
        recipientPhone: call.recipientPhone,
        message: call.message,
        locale: call.locale,
        donationId: call.donation.id,
        amount: call.donation.amount,
        donorName: [
          call.donation.donor?.firstName,
          call.donation.donor?.lastName,
        ]
          .filter(Boolean)
          .join(" "),
        split: call.donation.organizationDonations.map((od) => ({
          title:
            names.get(toLocale(call.locale))?.get(od.organizationInternalId) ??
            od.organizationInternalId,
          amount: od.amount,
        })),
      }));
    },

    async markCalled(id: number): Promise<boolean> {
      return giftsRepository.markCalled(id, new Date());
    },
  };
};
