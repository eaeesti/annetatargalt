import type { Core } from "@strapi/strapi";
import {
  validateIdCode,
  validateEmail,
  validateAmount,
} from "../../../../utils/donation";
import { BANKS, createRecurringPaymentLink } from "../../../../utils/banks";
import { oneOf } from "../../../../utils/narrow";
import { normalAddress } from "../../../../utils/address";
import montonio from "../../../../utils/montonio";
import { formatAmount } from "../../../../utils/money";
import { toLocale } from "../../../../utils/locale";
import {
  emailSummary,
  findEmailConfig,
  inLocale,
  sendEmail,
  taxNote,
} from "../../../../emails";
import { format, textIntoParagraphs, sanitize } from "../../../../utils/string";
import type { Donor } from "../../../../db/schema";
import type { GiftInput } from "../../../../utils/gift";
import { describeError } from "../../../../utils/describe-error";
import {
  publishedCampaignDates,
  strapiTable,
} from "../../../../strapi-internals";
import {
  donorsRepository,
  donationsRepository,
  recurringDonationsRepository,
  organizationDonationsRepository,
  organizationRecurringDonationsRepository,
  donationTransfersRepository,
} from "../../../../db/repositories";

// ─── Domain Types ────────────────────────────────────────────────────────────

interface OrgAmount {
  organizationInternalId: string;
  amount: number;
}

interface DonationInput {
  firstName: string;
  lastName: string;
  email: string;
  idCode?: string;
  amount: number;
  type: "recurring" | "onetime";
  paymentMethod?: string;
  bank?: string;
  companyName?: string | null;
  companyCode?: string | null;
  dedicationName?: string | null;
  dedicationEmail?: string | null;
  dedicationMessage?: string | null;
  comment?: string | null;
  // The site language the form was in; anything else means Estonian.
  locale?: string;
  // Whether the newsletter box was ticked; absent when the form didn't ask,
  // which leaves a new donor on it.
  newsletter?: boolean;
  amounts: OrgAmount[];
  // The gift form's: who it's for, and how they hear of it (see utils/gift)
  gift?: unknown;
}

interface ForeignDonationInput {
  firstName: string;
  lastName: string;
  email: string;
  amount: number;
  locale?: string;
}

type ValidationResult = { valid: true } | { valid: false; reason: string };

/** Whether two email addresses are the same one, as the emails treat them. */
function sameAddress(a: string | null, b: string | null | undefined): boolean {
  return (
    Boolean(a?.trim()) && normalAddress(a ?? "") === normalAddress(b ?? "")
  );
}

// ─── Email Helpers ───────────────────────────────────────────────────────────

/**
 * An organization as the site shows it, for what a donor reads. One taken off
 * the site since still has its draft, which keeps its name in their emails.
 */
async function publishedOrDraft<T>(
  find: (status: "published" | "draft") => Promise<T | null>,
): Promise<T | null> {
  return (await find("published")) ?? find("draft");
}

/**
 * The organizations whose shares the site's sums leave out, as the site
 * settings name them: support for the platform itself, and the one that
 * stands for donations made elsewhere.
 */
async function excludedFromSums(strapi: Core.Strapi): Promise<string[]> {
  const global = await strapi.documents("api::global.global").findFirst();
  if (!global) throw new Error("Global config not found");
  return [
    global.tipOrganizationInternalId,
    global.externalOrganizationInternalId,
  ].filter((id): id is string => Boolean(id));
}

/**
 * Whether a standing order's bank is one a form offers: one with a
 * standing-order link, one listed in Strapi, where an organization can add
 * any bank, or "other". A form on another site may send none.
 */
async function isOfferedBank(
  strapi: Core.Strapi,
  bank: unknown,
): Promise<boolean> {
  if (bank === undefined || bank === null || bank === "") return true;
  // Before it's looked up: an object would be read as a query of its own
  if (typeof bank !== "string") return false;
  if (bank === "other" || oneOf(bank, BANKS)) return true;
  const listed = await strapiTable<{ id: number }>(
    strapi,
    "elements.bank-icon",
  ).findOne({ where: { bank }, select: ["id"] });
  return listed !== null;
}

// ─── Service ─────────────────────────────────────────────────────────────────

/** The most organizations one donation can be split between. */
const MAX_ORGANIZATION_AMOUNTS = 50;

export default ({ strapi }: { strapi: Core.Strapi }) => ({
  async validateDonation(donation: DonationInput): Promise<ValidationResult> {
    if (!donation) {
      return { valid: false, reason: "No donation provided" };
    }

    if (
      donation.newsletter !== undefined &&
      typeof donation.newsletter !== "boolean"
    ) {
      return { valid: false, reason: "Invalid newsletter choice" };
    }

    if (!donation.firstName) {
      return { valid: false, reason: "No first name provided" };
    }

    if (!donation.lastName) {
      return { valid: false, reason: "No last name provided" };
    }

    if (donation.idCode && !validateIdCode(donation.idCode)) {
      return { valid: false, reason: `Invalid ID code: ${donation.idCode}` };
    }

    if (!donation.email) {
      return { valid: false, reason: "No email provided" };
    }

    if (!validateEmail(donation.email)) {
      return { valid: false, reason: `Invalid email: ${donation.email}` };
    }

    if (!donation.amount) {
      return { valid: false, reason: "No amount provided" };
    }

    if (!validateAmount(donation.amount)) {
      return { valid: false, reason: `Invalid amount: ${donation.amount}` };
    }

    if (donation.amount >= 1500000) {
      return { valid: false, reason: "Amount must be smaller than 15000€" };
    }

    if (!donation.type) {
      return { valid: false, reason: "No donation type provided" };
    }

    if (!["recurring", "onetime"].includes(donation.type)) {
      return {
        valid: false,
        reason: `Invalid donation type: ${donation.type}`,
      };
    }

    if (donation.type === "onetime") {
      if (
        !["paymentInitiation", "cardPayments"].includes(
          donation.paymentMethod ?? "",
        )
      ) {
        return {
          valid: false,
          reason: `Invalid payment method: ${donation.paymentMethod}`,
        };
      }
    } else if (!(await isOfferedBank(strapi, donation.bank))) {
      return { valid: false, reason: "Invalid bank" };
    }

    if (donation.companyName || donation.companyCode) {
      if (!donation.companyName) {
        return { valid: false, reason: "No company name provided" };
      }

      if (!donation.companyCode) {
        return { valid: false, reason: "No company code provided" };
      }
    }

    if (donation.dedicationName || donation.dedicationEmail) {
      if (!donation.dedicationName) {
        return { valid: false, reason: "No dedication name provided" };
      }

      if (!donation.dedicationEmail) {
        return { valid: false, reason: "No dedication email provided" };
      }

      if (!validateEmail(donation.dedicationEmail)) {
        return {
          valid: false,
          reason: `Invalid dedication email: ${donation.email}`,
        };
      }
    }

    return this.validateOrganizationAmounts(donation.amounts, donation.amount);
  },

  /**
   * A split of `total` cents between organizations: each one active and on
   * the site, each share whole cents, all of them adding up to the total.
   */
  async validateOrganizationAmounts(
    amounts: OrgAmount[],
    total: number,
  ): Promise<ValidationResult> {
    // More than every organization there is, with the tip: a longer list
    // isn't from the form, and each entry costs work to check.
    if (
      !Array.isArray(amounts) ||
      amounts.length === 0 ||
      amounts.length > MAX_ORGANIZATION_AMOUNTS
    ) {
      return { valid: false, reason: "Invalid organization amounts" };
    }

    for (const { organizationInternalId, amount } of amounts) {
      if (!Number.isInteger(amount) || amount <= 0) {
        return {
          valid: false,
          reason: `Invalid organization amount: ${amount}`,
        };
      }

      if (
        !organizationInternalId ||
        typeof organizationInternalId !== "string"
      ) {
        return {
          valid: false,
          reason: "organizationInternalId is required",
        };
      }
    }

    // All of them in one query, rather than one for each
    const internalIds = [
      ...new Set(amounts.map((a) => a.organizationInternalId)),
    ];
    const organizations = await strapi
      .documents("api::organization.organization")
      .findMany({
        filters: { internalId: { $in: internalIds } },
        fields: ["id", "active", "internalId"],
        // Only what the site shows: not an organization still in draft
        status: "published",
        // Room for an internal ID that more than one entry has by mistake
        limit: internalIds.length * 4,
      });
    for (const internalId of internalIds) {
      const organization = organizations.find(
        (o) => o.internalId === internalId,
      );
      if (!organization || !organization.active) {
        return {
          valid: false,
          reason: `Not a valid organization: ${internalId}`,
        };
      }
    }

    const amountSum = amounts.reduce(
      (acc, { amount }: OrgAmount) => acc + amount,
      0,
    );
    if (amountSum !== total) {
      return {
        valid: false,
        reason: "Organization amounts do not add up to the total amount",
      };
    }

    return { valid: true };
  },

  validateForeignDonation(donation: ForeignDonationInput): ValidationResult {
    if (!donation) {
      return { valid: false, reason: "No donation provided" };
    }

    if (!donation.firstName) {
      return { valid: false, reason: "No first name provided" };
    }

    if (!donation.lastName) {
      return { valid: false, reason: "No last name provided" };
    }

    if (!donation.email) {
      return { valid: false, reason: "No email provided" };
    }

    if (!validateEmail(donation.email)) {
      return { valid: false, reason: `Invalid email: ${donation.email}` };
    }

    if (!donation.amount) {
      return { valid: false, reason: "No amount provided" };
    }

    if (!validateAmount(donation.amount)) {
      return { valid: false, reason: `Invalid amount: ${donation.amount}` };
    }

    if (donation.amount >= 1500000) {
      return { valid: false, reason: "Amount must be smaller than 15000€" };
    }

    return { valid: true };
  },

  async createMontonioPayload(
    donation: { id: number; amount: number; locale: string },
    {
      paymentMethod = "paymentInitiation",
      currency = "EUR",
      customReturnUrl,
      externalDonation = false,
    }: {
      paymentMethod?: string;
      currency?: string;
      customReturnUrl?: string;
      externalDonation?: boolean;
    } = {},
  ) {
    const locale = toLocale(donation.locale);
    const donationInfo = await inLocale(locale, (l) =>
      strapi
        .documents("api::donation-info.donation-info")
        .findFirst({ locale: l }),
    );
    if (!donationInfo) throw new Error("Donation info not found");

    const amount = donation.amount / 100;

    const returnUrl = customReturnUrl
      ? customReturnUrl
      : `${process.env.FRONTEND_URL}/${donationInfo.returnPath}`;

    const merchantReferencePrefix = externalDonation
      ? donationInfo.externalMerchantReferencePrefix
      : donationInfo.merchantReferencePrefix;

    const payload = {
      merchantReference: `${merchantReferencePrefix} ${donation.id}`,
      returnUrl,
      notificationUrl: `${process.env.MONTONIO_RETURN_URL}/confirm`,
      grandTotal: amount,
      currency,
      locale,
      payment: {
        amount,
        currency,
        method: paymentMethod,
        methodOptions: {
          preferredCountry: "EE",
          preferredLocale: locale,
        },
      },
    };

    return payload;
  },

  async createDonation(
    donation: DonationInput,
    customReturnUrl?: string,
    externalDonation?: boolean,
  ) {
    // A gift whose recipient chooses has the donor's own split until they
    // do, or the default one when the donor gave none (GiftService.prepare).
    const gift =
      donation.gift === undefined || externalDonation
        ? null
        : await strapi
            .plugin("donations")
            .service("gift")
            .prepare(donation, donation.amounts);
    if (gift) donation = { ...donation, amounts: gift.amounts };

    const validation = await this.validateDonation(donation);

    if (!validation.valid) {
      throw new Error(validation.reason);
    }

    const donorService = strapi.plugin("donations").service("donor");
    const donor = donation.idCode
      ? await donorService.findOrCreateDonor(donation)
      : await donorService.findOrCreateDonorByEmail(donation);

    // The newsletter choice is for the address typed on the form, so it
    // counts only when that's the donor's own: a returning donor is found by
    // their ID code, which someone else may know. The box starts unticked,
    // so leaving it so is no "no": an address we know keeps its setting,
    // and only a new one starts without the newsletter (findOrCreateDonor).
    // A "yes" waits for money, kept with the donation or the standing order.
    const input = {
      ...donation,
      newsletter: sameAddress(donor.email, donation.email)
        ? donation.newsletter
        : undefined,
    };

    if (donation.type === "recurring") {
      try {
        const { redirectURL } = await this.createRecurringDonation({
          donation: input,
          donor,
          externalDonation,
        });

        return { redirectURL };
      } catch (error) {
        // Not the error itself: a failed query's repeats the donor's and
        // the gift's personal data
        console.error(
          `A recurring donation wasn't made: ${describeError(error)}`,
        );
        throw new Error("Failed to create recurring donation");
      }
    }

    try {
      const { redirectURL } = await this.createSingleDonation({
        donation: input,
        donor,
        customReturnUrl,
        externalDonation,
        gift: gift?.gift,
      });
      return { redirectURL };
    } catch (error) {
      // Not the error itself: a failed query's repeats the donor's and the
      // gift's personal data
      console.error(`A single donation wasn't made: ${describeError(error)}`);
      throw new Error("Failed to create single donation");
    }
  },

  async createForeignDonation(donation: ForeignDonationInput) {
    const validation = await this.validateForeignDonation(donation);

    if (!validation.valid) {
      throw new Error(validation.reason);
    }

    const donor = await strapi
      .plugin("donations")
      .service("donor")
      .findOrCreateDonorByEmail(donation);

    const donationEntry = await donationsRepository.create({
      donorId: donor.id,
      amount: donation.amount,
      datetime: new Date(),
      comment: "Foreign donation",
      locale: toLocale(donation.locale),
    });

    const global = await strapi.documents("api::global.global").findFirst();
    if (!global) throw new Error("Global config not found");

    if (!global.tipOrganizationInternalId) {
      throw new Error("Tip organization internalId not configured");
    }

    const tipInternalId = global.tipOrganizationInternalId;

    await organizationDonationsRepository.create({
      donationId: donationEntry.id,
      organizationInternalId: tipInternalId,
      amount: donation.amount,
    });

    const payload = await this.createMontonioPayload(donationEntry, {
      paymentMethod: "cardPayments",
    });

    const redirectURL = await montonio.fetchRedirectUrl(payload);

    return { redirectURL };
  },

  async createSingleDonation({
    donation,
    donor,
    customReturnUrl,
    externalDonation,
    gift,
  }: {
    donation: DonationInput;
    donor: Donor;
    customReturnUrl?: string;
    externalDonation?: boolean;
    gift?: GiftInput;
  }) {
    const donationEntry = await donationsRepository.create({
      donorId: donor.id,
      amount: donation.amount,
      datetime: new Date(),
      companyName: donation.companyName,
      companyCode: donation.companyCode,
      // A gift's recipient hears of it from the gift instead.
      dedicationName: gift ? null : donation.dedicationName,
      dedicationEmail: gift ? null : donation.dedicationEmail,
      dedicationMessage: gift ? null : donation.dedicationMessage,
      comment: donation.comment,
      externalDonation: externalDonation || false,
      locale: toLocale(donation.locale),
      // A "yes" counts when the donation is paid (the confirm handler). A
      // "no" unsubscribes nobody: only a new donor starts without it.
      newsletter: donation.newsletter ?? null,
    });

    const organizationDonationsData = donation.amounts.map(
      ({ organizationInternalId, amount }: OrgAmount) => ({
        donationId: donationEntry.id,
        organizationInternalId,
        amount,
      }),
    );

    await organizationDonationsRepository.createMany(organizationDonationsData);

    if (gift) {
      await strapi
        .plugin("donations")
        .service("gift")
        .create(donationEntry.id, gift);
    }

    const payload = await this.createMontonioPayload(donationEntry, {
      paymentMethod: donation.paymentMethod,
      customReturnUrl,
      externalDonation,
    });
    const redirectURL = await montonio.fetchRedirectUrl(payload);

    return { redirectURL };
  },

  async createRecurringDonation({
    donation,
    donor,
    externalDonation,
  }: {
    donation: DonationInput;
    donor: Donor;
    externalDonation?: boolean;
  }) {
    const recurringDonationEntry = await recurringDonationsRepository.create({
      donorId: donor.id,
      amount: donation.amount,
      bank: donation.bank,
      datetime: new Date(),
      companyName: donation.companyName,
      companyCode: donation.companyCode,
      comment: donation.comment,
      locale: toLocale(donation.locale),
      // A "yes", waiting for the first payment; a "no" unsubscribes nobody.
      newsletter: donation.newsletter === true ? true : null,
    });

    const organizationRecurringDonationsData = donation.amounts.map(
      ({ organizationInternalId, amount }: OrgAmount) => ({
        recurringDonationId: recurringDonationEntry.id,
        organizationInternalId,
        amount,
      }),
    );

    await organizationRecurringDonationsRepository.createMany(
      organizationRecurringDonationsData,
    );

    const donationInfo = await strapi
      .documents("api::donation-info.donation-info")
      .findFirst();
    if (!donationInfo) throw new Error("Donation info not found");

    const description =
      (externalDonation
        ? donationInfo.externalRecurringPaymentComment
        : donationInfo.recurringPaymentComment) ?? "";

    // "other", or no bank, has no standing-order link
    const bank = oneOf(donation.bank, BANKS);
    const recurringPaymentLink = !bank
      ? ""
      : createRecurringPaymentLink(
          bank,
          {
            iban: donationInfo.iban ?? "",
            recipient: donationInfo.recipient ?? "",
            description,
          },
          donation.amount / 100,
        );

    // Nothing waits for this email, so its failure is caught here: a
    // rejected promise that nothing handles ends the whole Node process.
    setTimeout(
      () => {
        const sending = externalDonation
          ? this.sendExternalRecurringConfirmationEmail(
              recurringDonationEntry.id,
            )
          : this.sendRecurringConfirmationEmail(recurringDonationEntry.id);
        sending.catch((error: unknown) => {
          strapi.log.error(
            `Recurring donation ${recurringDonationEntry.id}'s confirmation email wasn't sent: ${String(error)}`,
          );
        });
      },
      3 * 60 * 1000,
    );

    return { redirectURL: recurringPaymentLink };
  },

  async sendConfirmationEmail(donationId: number) {
    const global = await strapi.documents("api::global.global").findFirst();
    if (!global) throw new Error("Global config not found");

    const donation = await this.getDonationWithDetails(donationId);

    if (!donation) {
      throw new Error(`Donation ${donationId} not found`);
    }

    if (!donation.donor) {
      throw new Error(`Donation ${donationId} has no associated donor`);
    }

    const emailConfig = await findEmailConfig(strapi, donation.locale);
    if (!emailConfig) throw new Error("Email config not found");

    const template = {
      subject: emailConfig.confirmationSubject,
      text: emailConfig.confirmationText,
      html: emailConfig.confirmationHtml,
    };

    const data = {
      firstName: donation.donor.firstName,
      firstNameHtml: sanitize(donation.donor.firstName ?? ""),
      lastName: donation.donor.lastName,
      lastNameHtml: sanitize(donation.donor.lastName ?? ""),
      amount: formatAmount(donation.amount / 100, donation.locale),
      currency: global.currency,
      summary: emailSummary(
        donation.organizationDonations,
        global.currency,
        donation.locale,
      ),
      ...taxNote(emailConfig, donation.donor.idCode, donation),
    };

    await sendEmail(strapi, {
      recipient: {
        to: donation.donor.email,
        replyTo: emailConfig.confirmationReplyTo,
      },
      template,
      data,
      locale: donation.locale,
      emailConfig,
      donorId: donation.donor.id,
    });
  },

  async sendExternalConfirmationEmail(donationId: number) {
    const global = await strapi.documents("api::global.global").findFirst();
    if (!global) throw new Error("Global config not found");

    const donation = await donationsRepository.findById(donationId);
    if (!donation) {
      throw new Error(`Donation ${donationId} not found`);
    }

    if (!donation.donorId) {
      throw new Error(`Donation ${donationId} has no associated donor`);
    }

    const donor = await donorsRepository.findById(donation.donorId);
    if (!donor) {
      throw new Error(`Donor ${donation.donorId} not found`);
    }

    const locale = toLocale(donation.locale);
    const emailConfig = await findEmailConfig(strapi, locale);
    if (!emailConfig) throw new Error("Email config not found");

    const template = {
      subject: emailConfig.externalConfirmationSubject,
      text: emailConfig.externalConfirmationText,
      html: emailConfig.externalConfirmationHtml,
    };

    const data = {
      firstName: donor.firstName,
      firstNameHtml: sanitize(donor.firstName ?? ""),
      lastName: donor.lastName,
      lastNameHtml: sanitize(donor.lastName ?? ""),
      amount: formatAmount(donation.amount / 100, locale),
      currency: global.currency,
    };

    await sendEmail(strapi, {
      recipient: { to: donor.email, replyTo: emailConfig.confirmationReplyTo },
      template,
      data,
      locale,
      emailConfig,
      donorId: donor.id,
    });
  },

  async sendRecurringConfirmationEmail(recurringDonationId: number) {
    const global = await strapi.documents("api::global.global").findFirst();
    if (!global) throw new Error("Global config not found");

    const recurringDonation =
      await this.getRecurringDonationWithDetails(recurringDonationId);

    if (!recurringDonation) {
      throw new Error(`Recurring donation ${recurringDonationId} not found`);
    }

    if (!recurringDonation.donor) {
      throw new Error(
        `Recurring donation ${recurringDonationId} has no associated donor`,
      );
    }

    const { locale } = recurringDonation;
    const emailConfig = await findEmailConfig(strapi, locale);
    if (!emailConfig) throw new Error("Email config not found");

    const template = {
      subject: emailConfig.recurringConfirmationSubject,
      text: emailConfig.recurringConfirmationText,
      html: emailConfig.recurringConfirmationHtml,
    };

    const data = {
      firstName: recurringDonation.donor.firstName,
      firstNameHtml: sanitize(recurringDonation.donor.firstName ?? ""),
      lastName: recurringDonation.donor.lastName,
      lastNameHtml: sanitize(recurringDonation.donor.lastName ?? ""),
      amount: formatAmount(recurringDonation.amount / 100, locale),
      currency: global.currency,
      summary: emailSummary(
        recurringDonation.organizationRecurringDonations,
        global.currency,
        locale,
      ),
      ...taxNote(
        emailConfig,
        recurringDonation.donor.idCode,
        recurringDonation,
      ),
    };

    await sendEmail(strapi, {
      recipient: {
        to: recurringDonation.donor.email,
        replyTo: emailConfig.confirmationReplyTo,
      },
      template,
      data,
      locale,
      emailConfig,
      donorId: recurringDonation.donor.id,
    });
  },

  async sendExternalRecurringConfirmationEmail(recurringDonationId: number) {
    const global = await strapi.documents("api::global.global").findFirst();
    if (!global) throw new Error("Global config not found");

    const recurringDonation =
      await recurringDonationsRepository.findById(recurringDonationId);
    if (!recurringDonation) {
      throw new Error(`Recurring donation ${recurringDonationId} not found`);
    }

    const donor = await donorsRepository.findById(recurringDonation.donorId);
    if (!donor) {
      throw new Error(`Donor ${recurringDonation.donorId} not found`);
    }

    const locale = toLocale(recurringDonation.locale);
    const emailConfig = await findEmailConfig(strapi, locale);
    if (!emailConfig) throw new Error("Email config not found");

    const template = {
      subject: emailConfig.externalRecurringConfirmationSubject,
      text: emailConfig.externalRecurringConfirmationText,
      html: emailConfig.externalRecurringConfirmationHtml,
    };

    const data = {
      firstName: donor.firstName,
      firstNameHtml: sanitize(donor.firstName ?? ""),
      lastName: donor.lastName,
      lastNameHtml: sanitize(donor.lastName ?? ""),
      amount: formatAmount(recurringDonation.amount / 100, locale),
      currency: global.currency,
    };

    await sendEmail(strapi, {
      recipient: { to: donor.email, replyTo: emailConfig.confirmationReplyTo },
      template,
      data,
      locale,
      emailConfig,
      donorId: donor.id,
    });
  },

  async sendDedicationEmail(donationId: number) {
    const global = await strapi.documents("api::global.global").findFirst();
    if (!global) throw new Error("Global config not found");

    const donationWithDetails = await this.getDonationWithDetails(donationId);

    if (!donationWithDetails) {
      throw new Error(`Donation ${donationId} not found`);
    }

    if (!donationWithDetails.donor) {
      throw new Error(`Donation ${donationId} has no associated donor`);
    }

    const donation = await donationsRepository.findById(donationId);
    if (!donation) {
      throw new Error(`Donation ${donationId} not found`);
    }

    const { locale } = donationWithDetails;
    const emailConfig = await findEmailConfig(strapi, locale);
    if (!emailConfig) throw new Error("Email config not found");

    const template = {
      subject: emailConfig.dedicationSubject,
      text: format(emailConfig.dedicationText ?? "", {
        message: donation.dedicationMessage
          ? (emailConfig.dedicationMessageText ?? "")
          : "",
      }),
      html: format(emailConfig.dedicationHtml ?? "", {
        messageHtml: donation.dedicationMessage
          ? (emailConfig.dedicationMessageHtml ?? "")
          : "",
      }),
    };

    const donorName = `${donationWithDetails.donor.firstName} ${donationWithDetails.donor.lastName}`;
    const dedicationMessage = `"${donation.dedicationMessage}"`;
    const summary = emailSummary(
      donationWithDetails.organizationDonations,
      global.currency,
      locale,
    );

    const data = {
      dedicationName: donation.dedicationName,
      donorName,
      amount: formatAmount(donation.amount / 100, locale),
      currency: global.currency,
      dedicationMessage,
      dedicationNameHtml: sanitize(donation.dedicationName ?? ""),
      donorNameHtml: sanitize(donorName),
      dedicationMessageHtml: textIntoParagraphs(sanitize(dedicationMessage)),
      summary,
    };

    // The person it's dedicated to isn't a donor, and has no emails to choose.
    await sendEmail(strapi, {
      recipient: {
        to: donation.dedicationEmail,
        replyTo: donationWithDetails.donor.email,
      },
      template,
      data,
      locale,
      emailConfig,
      donorId: null,
    });
  },

  async export() {
    const causes = await strapi.documents("api::cause.cause").findMany({
      sort: "id",
    });

    const organizations = (
      await strapi.documents("api::organization.organization").findMany({
        sort: "id",
        populate: ["cause"],
      })
    ).map((organization) => ({
      ...organization,
      cause: organization.cause ? organization.cause.id : null,
    }));

    const donors = await donorsRepository.findAll();

    const recurringDonations = (
      await recurringDonationsRepository.findAll()
    ).map((recurringDonation) => ({
      ...recurringDonation,
      donor: recurringDonation.donor ? recurringDonation.donor.id : null,
    }));

    const organizationRecurringDonations = (
      await organizationRecurringDonationsRepository.findAll()
    ).map((organizationRecurringDonation) => ({
      ...organizationRecurringDonation,
      recurringDonation: organizationRecurringDonation.recurringDonation
        ? organizationRecurringDonation.recurringDonation.id
        : null,
    }));

    const donations = (await donationsRepository.findAll()).map((donation) => ({
      ...donation,
      donor: donation.donor ? donation.donor.id : null,
      recurringDonation: donation.recurringDonationId,
      donationTransfer: donation.donationTransferId,
    }));

    const organizationDonations = (
      await organizationDonationsRepository.findAll()
    ).map((organizationDonation) => ({
      ...organizationDonation,
      donation: organizationDonation.donation
        ? organizationDonation.donation.id
        : null,
    }));

    const donationTransfers = (
      await donationTransfersRepository.findAllWithDonations()
    ).map((donationTransfer) => ({
      ...donationTransfer,
      donations: donationTransfer.donations.map((donation) => donation.id),
    }));

    return {
      causes,
      organizations,
      donors,
      recurringDonations,
      organizationRecurringDonations,
      donations,
      organizationDonations,
      donationTransfers,
    };
  },

  async sumOfFinalizedDonations() {
    return donationsRepository.sumFinalizedDonations({
      excludeOrganizationInternalIds: await excludedFromSums(strapi),
      externalDonation: false,
    });
  },

  /**
   * What a campaign section's donations add up to, from its start date to
   * its end date, counted as sumOfFinalizedDonations counts. Null unless it's
   * a campaign on a published page with both dates (publishedCampaignDates):
   * only ranges editors have published can be summed, so nobody can narrow
   * one down to a single person's donation.
   */
  async sumOfCampaignDonations(sectionId: number): Promise<number | null> {
    const dates = await publishedCampaignDates(strapi, sectionId);
    if (!dates) return null;
    return donationsRepository.sumFinalizedDonationsInRange({
      dateFrom: dates.startDate,
      dateTo: dates.endDate,
      excludeOrganizationInternalIds: await excludedFromSums(strapi),
      externalDonation: false,
    });
  },

  async findTransactionDonation({
    idCode,
    date,
    amount,
  }: {
    idCode: string;
    date: string;
    amount: number;
  }) {
    const donor = await donorsRepository.findByIdCode(idCode);

    if (!donor) {
      throw new Error("Donor not found");
    }

    const noonUtc = new Date(`${date}T12:00:00.000Z`);
    const noonParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Tallinn",
      hour: "numeric",
      hour12: false,
    }).formatToParts(noonUtc);
    const tallinnNoonHour = parseInt(
      noonParts.find((p) => p.type === "hour")?.value ?? "0",
    );
    const offsetMs = (tallinnNoonHour - 12) * 3600 * 1000;

    const startDate = new Date(
      new Date(`${date}T00:00:00.000Z`).getTime() - offsetMs,
    );
    const endDate = new Date(
      new Date(`${date}T23:59:59.999Z`).getTime() - offsetMs,
    );

    const donations = await donationsRepository.findByTransaction({
      idCode,
      amount: Math.round(amount * 100),
      dateFrom: startDate,
      dateTo: endDate,
    });

    if (donations.length === 0) {
      return null;
    }

    if (donations.length > 1) {
      throw new Error("Multiple donations found");
    }

    return donations[0];
  },

  async getDonationWithDetails(donationId: number) {
    const donation =
      await donationsRepository.findByIdWithRelations(donationId);

    if (!donation) {
      return null;
    }

    const donor = donation.donorId
      ? await donorsRepository.findById(donation.donorId)
      : undefined;

    // In the donor's language: these titles and links go into their emails
    // and onto the page they return to.
    const locale = toLocale(donation.locale);
    const organizationDonations = await Promise.all(
      donation.organizationDonations.map(async (orgDonation) => {
        const organization = await publishedOrDraft((status) =>
          inLocale(locale, (l) =>
            strapi.documents("api::organization.organization").findFirst({
              filters: { internalId: orgDonation.organizationInternalId },
              populate: ["cause"],
              locale: l,
              status,
            }),
          ),
        );

        return {
          id: orgDonation.id,
          amount: orgDonation.amount,
          organization,
        };
      }),
    );

    return {
      id: donation.id,
      amount: donation.amount,
      locale,
      donor,
      companyName: donation.companyName,
      companyCode: donation.companyCode,
      organizationDonations,
    };
  },

  async getRecurringDonationWithDetails(recurringDonationId: number) {
    const recurringDonation =
      await recurringDonationsRepository.findById(recurringDonationId);

    if (!recurringDonation) {
      return null;
    }

    const donor = await donorsRepository.findById(recurringDonation.donorId);

    const organizationRecurringDonations =
      await organizationRecurringDonationsRepository.findByRecurringDonationId(
        recurringDonationId,
      );

    const locale = toLocale(recurringDonation.locale);
    const organizationRecurringDonationsWithOrgs = await Promise.all(
      organizationRecurringDonations.map(async (orgRecurringDonation) => {
        const organization = await publishedOrDraft((status) =>
          inLocale(locale, (l) =>
            strapi.documents("api::organization.organization").findFirst({
              filters: {
                internalId: orgRecurringDonation.organizationInternalId,
              },
              locale: l,
              status,
            }),
          ),
        );

        return {
          id: orgRecurringDonation.id,
          amount: orgRecurringDonation.amount,
          organization,
        };
      }),
    );

    return {
      id: recurringDonation.id,
      amount: recurringDonation.amount,
      locale,
      donor,
      companyName: recurringDonation.companyName,
      companyCode: recurringDonation.companyCode,
      organizationRecurringDonations: organizationRecurringDonationsWithOrgs,
    };
  },
});
