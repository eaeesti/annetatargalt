import type { Core } from "@strapi/strapi";
import type { Context } from "koa";
import montonio, {
  donationIdOf,
  paymentOf,
  type MontonioDecodedToken,
} from "../../../../utils/montonio";
import { DonationsRepository } from "../../../../db/repositories/donations.repository";
import { giftsRepository } from "../../../../db/repositories/gifts.repository";
import {
  FixedWindowLimiter,
  isInternalAddress,
} from "../../../../utils/rate-limiter";
import { isAllowedReturnUrl } from "../../../../utils/return-url";
import { withoutEmailAddresses } from "../../../../utils/string";
import { isRecord } from "../../../../utils/narrow";

const donationsRepo = new DonationsRepository();

const RECURRING_WINDOW_MS = 60 * 60 * 1000;

// Setting up a recurring donation mails standing-order instructions to
// whatever address the request names, with no payment, no account and no
// challenge in front of it — so an unauthenticated caller can use this to make
// the org's mail account send to anybody, as often as it likes. That burns
// sender reputation and can get the mail account suspended, which would take
// every donation receipt down with it.
//
// Setting one up is a rare, deliberate act: a donor does it once. Five an hour
// from one address is far more than a real person needs and far less than a
// script wants. Keyed per address and, separately, per recipient, because the
// second is what stops one victim being mail-bombed from many addresses.
const recurringSetupsPerIp = new FixedWindowLimiter(5, RECURRING_WINDOW_MS);
const recurringSetupsPerRecipient = new FixedWindowLimiter(
  3,
  RECURRING_WINDOW_MS,
);

/**
 * Consume recurring-setup allowance for this request, or report that the
 * caller is over it. Both limiters are checked before either is charged, so a
 * request turned away by one doesn't quietly eat the other's budget.
 */
function allowRecurringSetup(ctx: Context, email: unknown): boolean {
  const ip = ctx.request.ip;
  // While SERVER_PROXY is off every donor shares the proxy's address, so a
  // per-IP bucket would throttle all of them together rather than any one of
  // them — the sixth genuine donor of the hour would be turned away. The
  // per-recipient bucket doesn't depend on the address, so it keeps working
  // either way and still covers the mail-bombing case.
  const useIp = !isInternalAddress(ip);
  const recipient = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (useIp && recurringSetupsPerIp.isLimited(ip)) return false;
  if (recipient && recurringSetupsPerRecipient.isLimited(recipient)) {
    return false;
  }

  if (useIp) recurringSetupsPerIp.record(ip);
  if (recipient) recurringSetupsPerRecipient.record(recipient);
  return true;
}

// A one-off donation sends no email until it's paid, but each one writes
// rows and asks the payment provider for a payment page. A donor may try a
// few times, with another bank or card; twenty an hour from one address is
// more than that and far less than a script wants.
const ONE_OFF_WINDOW_MS = 60 * 60 * 1000;
const oneOffDonationsPerIp = new FixedWindowLimiter(20, ONE_OFF_WINDOW_MS);

/**
 * Consume one-off donation allowance for this request, or report that the
 * caller is over it. Behind a proxy that hides donors' addresses there is no
 * per-donor key, and nothing is limited (see isInternalAddress).
 */
function allowOneOffDonation(ctx: Context): boolean {
  const ip = ctx.request.ip;
  if (isInternalAddress(ip)) return true;
  if (oneOffDonationsPerIp.isLimited(ip)) return false;
  oneOffDonationsPerIp.record(ip);
  return true;
}

const TOO_MANY_DONATIONS = {
  error: "Too many donations from here. Try again in an hour.",
};

/**
 * What kind of error a failed query is, and the database's code for why, as
 * "value too long" is 22001. Not its message: that lists the values the query
 * was given.
 */
function queryFailure(error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  const cause = isRecord(error) ? error.cause : undefined;
  return isRecord(cause) && typeof cause.code === "string"
    ? `${name} ${cause.code}`
    : name;
}

/** Whether the token's donation has been finalized, as its webhook does once it's paid */
async function paidSince(decoded: MontonioDecodedToken) {
  const id = donationIdOf(decoded);
  if (id === null) return false;
  const donation = await donationsRepo.findById(id);
  return donation?.finalized === true;
}

export default ({ strapi }: { strapi: Core.Strapi }) => ({
  async donate(ctx: Context) {
    const donation = ctx.request.body;

    if (
      donation?.type === "recurring" &&
      !allowRecurringSetup(ctx, donation?.email)
    ) {
      // Status must be passed to send() — Strapi's send(data, status = 200)
      // overwrites any ctx.status set beforehand.
      return ctx.send(
        { error: "Too many recurring donation setups. Try again later." },
        429,
      );
    }
    if (donation?.type !== "recurring" && !allowOneOffDonation(ctx)) {
      return ctx.send(TOO_MANY_DONATIONS, 429);
    }

    try {
      const { redirectURL } = await strapi
        .plugin("donations")
        .service("donation")
        .createDonation(donation);
      return ctx.send({ redirectURL });
    } catch (error: unknown) {
      return ctx.badRequest(
        error instanceof Error ? error.message : String(error),
      );
    }
  },

  async donateExternal(ctx: Context) {
    const returnUrl = ctx.request.body.returnUrl;
    if (!returnUrl) {
      return ctx.badRequest("No return URL provided");
    }
    if (!isAllowedReturnUrl(returnUrl)) {
      return ctx.badRequest("Return URL is not an allowed destination");
    }

    if (
      ctx.request.body?.type === "recurring" &&
      !allowRecurringSetup(ctx, ctx.request.body?.email)
    ) {
      // Status must be passed to send() — Strapi's send(data, status = 200)
      // overwrites any ctx.status set beforehand.
      return ctx.send(
        { error: "Too many recurring donation setups. Try again later." },
        429,
      );
    }
    if (ctx.request.body?.type !== "recurring" && !allowOneOffDonation(ctx)) {
      return ctx.send(TOO_MANY_DONATIONS, 429);
    }

    const globalConfig = await strapi
      .documents("api::global.global")
      .findFirst();
    if (!globalConfig) {
      return ctx.badRequest("Global config not found");
    }

    const donation = {
      ...ctx.request.body,
      comment: `Return URL: ${returnUrl}`,
      amounts: [
        {
          amount: ctx.request.body.amount,
          organizationInternalId: globalConfig.externalOrganizationInternalId,
        },
      ],
    };

    try {
      const { redirectURL } = await strapi
        .plugin("donations")
        .service("donation")
        .createDonation(donation, returnUrl, true);
      return ctx.send({ redirectURL });
    } catch (error: unknown) {
      return ctx.badRequest(
        error instanceof Error ? error.message : String(error),
      );
    }
  },

  async donateForeign(ctx: Context) {
    const donation = ctx.request.body;
    if (!allowOneOffDonation(ctx)) return ctx.send(TOO_MANY_DONATIONS, 429);

    try {
      const { redirectURL } = await strapi
        .plugin("donations")
        .service("donation")
        .createForeignDonation(donation);
      return ctx.send({ redirectURL });
    } catch (error: unknown) {
      return ctx.badRequest(
        error instanceof Error ? error.message : String(error),
      );
    }
  },

  async confirm(ctx: Context) {
    const rawToken = ctx.request.query["order-token"];
    const orderToken = Array.isArray(rawToken) ? rawToken[0] : rawToken;

    if (!orderToken) {
      return ctx.badRequest("No order token provided");
    }

    let decoded: MontonioDecodedToken;
    try {
      decoded = montonio.decodeOrderToken(orderToken);
    } catch (error) {
      // Expired, or not a token: the sender's doing, not an error here
      if (montonio.isSendersMistake(error)) console.warn(error);
      else console.error(error);
      return ctx.badRequest("Invalid payment token");
    }

    // Montonio also reports payments that didn't go through, such as one the
    // donor abandoned. The donation keeps what it reports, and the report is
    // answered as received: an error would only make Montonio send it again,
    // for days.
    if (decoded.paymentStatus !== "PAID") {
      const id = donationIdOf(decoded);
      const status = decoded.paymentStatus ?? "no status";
      strapi.log.info(`Donation ${id ?? "?"}: Montonio reports ${status}`);
      if (decoded.paymentStatus && id !== null) {
        try {
          await donationsRepo.recordPaymentStatus(id, decoded.paymentStatus);
        } catch (error) {
          strapi.log.error(
            `Donation ${id}'s payment status wasn't recorded: ${String(error)}`,
          );
        }
      }
      return ctx.send(null, 204);
    }

    const id = donationIdOf(decoded);
    if (id === null) {
      return ctx.badRequest(
        "Invalid payment token: missing merchant reference",
      );
    }

    const donation = await donationsRepo.findById(id);

    if (!donation) {
      return ctx.badRequest("Donation not found");
    }

    let finalized;
    try {
      finalized = await donationsRepo.finalize(id, paymentOf(decoded));
    } catch (error) {
      // The donor's IBAN is among the query's values
      strapi.log.error(
        `Donation ${id} wasn't finalized: ${queryFailure(error)}`,
      );
      return ctx.badRequest("Failed to update donation");
    }

    // Montonio can report a payment more than once, and two reports can
    // arrive together. Only the one that finalized the donation sends its
    // emails; the others are answered as done, so Montonio stops retrying.
    if (!finalized) return ctx.send(null, 204);

    // The donation is paid and recorded whatever happens to its emails or
    // the donor's newsletter choice, so a failure is logged rather than
    // answered with an error: Montonio would only retry, and the retry would
    // find the donation already finalized.
    // A "yes" counts now; an unticked box only ever set a new address's.
    if (finalized.donorId && finalized.newsletter === true) {
      try {
        await strapi
          .plugin("donations")
          .service("donor")
          .applyNewsletterChoice(finalized.donorId, true);
      } catch (error) {
        strapi.log.error(
          `Donation ${id}'s newsletter choice wasn't applied: ${String(error)}`,
        );
      }
    }

    const service = strapi.plugin("donations").service("donation");
    // A gift's donor gets a receipt that says when it's on its way, and its
    // recipient their email, if it's due already. Without a template for
    // that receipt, the usual one goes.
    let giftReceipt = false;
    try {
      giftReceipt = await strapi
        .plugin("donations")
        .service("gift")
        .afterPaid(id);
    } catch (error) {
      strapi.log.error(
        `Donation ${id}'s gift wasn't handled: ${withoutEmailAddresses(String(error))}`,
      );
    }
    try {
      if (donation.externalDonation) {
        await service.sendExternalConfirmationEmail(id);
      } else if (!giftReceipt) {
        await service.sendConfirmationEmail(id);
      }
    } catch (error) {
      strapi.log.error(
        `Donation ${id}'s confirmation email wasn't sent: ${withoutEmailAddresses(String(error))}`,
      );
    }

    if (donation.dedicationEmail) {
      try {
        await service.sendDedicationEmail(id);
      } catch (error) {
        strapi.log.error(
          `Donation ${id}'s dedication email wasn't sent: ${String(error)}`,
        );
      }
    }

    // No content: what a bare send() already produced.
    return ctx.send(null, 204);
  },

  async decode(ctx: Context) {
    const rawToken = ctx.request.query["order-token"];
    const orderToken = Array.isArray(rawToken) ? rawToken[0] : rawToken;

    if (!orderToken) {
      return ctx.badRequest("No payment token provided");
    }

    let decoded: MontonioDecodedToken;
    try {
      decoded = montonio.decodeOrderToken(orderToken);
    } catch (error) {
      // Expired, or not a token: the sender's doing, not an error here
      if (montonio.isSendersMistake(error)) console.warn(error);
      else console.error(error);
      return ctx.badRequest("Invalid payment token");
    }

    // A donor who leaves the bank without paying comes back PENDING, as
    // does one whose payment is still on its way, and paid since if its
    // webhook has finalized the donation. Not paid, the thank-you page is
    // told the status: it asks again a while for PENDING, then goes back to
    // the form, telling the donor not to pay twice.
    if (
      decoded.paymentStatus !== "PAID" &&
      !(decoded.paymentStatus === "PENDING" && (await paidSince(decoded)))
    ) {
      return ctx.badRequest("Payment not paid", {
        paymentStatus: decoded.paymentStatus,
      });
    }

    const id = donationIdOf(decoded);
    if (id === null) {
      return ctx.badRequest(
        "Invalid payment token: missing merchant reference",
      );
    }

    const donation = await strapi
      .plugin("donations")
      .service("donation")
      .getDonationWithDetails(id);

    if (!donation) {
      return ctx.badRequest("Donation not found");
    }

    // getDonationWithDetails also backs the confirmation/dedication emails,
    // which need the donor's full row (email as the send-to address, etc.) —
    // but this is a public, auth:false endpoint, and the thank-you page's
    // CMS templates only ever use the donor's first name. The order-token
    // that gates this isn't forgeable, but it can still leak via browser
    // history, referrers, or a shared link, so don't hand back more of the
    // donor's data than the page renders.
    // A gift's recipient may choose where it goes, which the page says
    // instead of the split, and when it reaches them: only that of the gift.
    const gift = await giftsRepository.findByDonationId(id);
    // Only a line on the page: one that can't be made leaves it out, not
    // the page with the donation
    const deliveryOf = async (paid: NonNullable<typeof gift>) => {
      try {
        const line: unknown = await strapi
          .plugin("donations")
          .service("gift")
          .delivery(paid, donation.locale);
        return typeof line === "string" ? line : "";
      } catch (error) {
        strapi.log.error(
          `Donation ${id}'s gift's delivery line wasn't made: ${withoutEmailAddresses(String(error))}`,
        );
        return "";
      }
    };
    return ctx.send({
      donation: {
        id: donation.id,
        amount: donation.amount,
        locale: donation.locale,
        organizationDonations: donation.organizationDonations,
        donor: donation.donor
          ? { firstName: donation.donor.firstName }
          : undefined,
        gift: gift
          ? { chooser: gift.chooser, delivery: await deliveryOf(gift) }
          : null,
      },
    });
  },

  async export(ctx: Context) {
    const fullData = await strapi
      .plugin("donations")
      .service("donation")
      .export();

    return ctx.send(fullData);
  },

  async stats(ctx: Context) {
    let donationSum;
    try {
      donationSum = await strapi
        .plugin("donations")
        .service("donation")
        .sumOfFinalizedDonations();
    } catch (error) {
      console.error(error);
      return ctx.badRequest("Failed to get donation count");
    }

    return ctx.send({
      donationSum,
    });
  },

  /** A campaign section's sum, for its progress bar: see sumOfCampaignDonations. */
  async campaignStats(ctx: Context) {
    const id = String(ctx.params.id ?? "");
    if (!/^[1-9]\d{0,9}$/.test(id)) return ctx.notFound("No such campaign");

    let campaignSum: number | null;
    try {
      campaignSum = await strapi
        .plugin("donations")
        .service("donation")
        .sumOfCampaignDonations(Number(id));
    } catch (error) {
      console.error(error);
      return ctx.badRequest("Failed to get the campaign's sum");
    }
    if (campaignSum === null) return ctx.notFound("No such campaign");

    return ctx.send({ campaignSum });
  },

  async findTransaction(ctx: Context) {
    const { idCode, amount, date } = ctx.request.query;

    let donation;
    try {
      donation = await strapi
        .plugin("donations")
        .service("donation")
        .findTransactionDonation({ idCode, amount, date });
    } catch (error: unknown) {
      console.error(error);
      return ctx.badRequest(
        error instanceof Error ? error.message : String(error),
      );
    }

    return ctx.send({ donation });
  },
});
