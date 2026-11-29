import { describe, it, expect, vi } from "vitest";
import type { Core } from "@strapi/strapi";
import { campaignMessage, sendEmail } from "../../emails";
import type { EmailRecipient } from "../../strapi-internals";

/** A Strapi whose email plugin sends from `address`. */
function strapiSendingFrom(address: string) {
  const sendTemplatedEmail = vi.fn(async (_recipient: EmailRecipient) => {});
  // oxlint-disable-next-line typescript/consistent-type-assertions
  const strapi = {
    documents: () => ({ findFirst: async () => null }),
    plugin: () => ({ service: () => ({ sendTemplatedEmail }) }),
    config: {
      get: (key: string) =>
        key === "plugin::email.settings.defaultFrom" ? address : undefined,
    },
    log: { error: vi.fn() },
  } as unknown as Core.Strapi;
  return { strapi, sendTemplatedEmail };
}

async function receiptSender(address: string, senderName: string | null) {
  const { strapi, sendTemplatedEmail } = strapiSendingFrom(address);
  await sendEmail(strapi, {
    recipient: { to: "mari@example.org" },
    template: { subject: "Aitäh", text: "Aitäh!", html: "<p>Aitäh!</p>" },
    data: {},
    locale: "et",
    emailConfig: { senderName },
    donorId: null,
  });
  return sendTemplatedEmail.mock.calls[0]?.[0].from;
}

// Without a name, Gmail shows one made up from the address: "Info".
describe("an email is from", () => {
  it("the email config's sender name, beside the address", async () => {
    expect(await receiptSender("info@example.org", " Example Giving ")).toEqual(
      { name: "Example Giving", address: "info@example.org" },
    );
  });

  it("the email plugin's default sender while there's no name", async () => {
    expect(await receiptSender("info@example.org", null)).toBeUndefined();
    expect(await receiptSender("info@example.org", " ")).toBeUndefined();
  });

  it("the email plugin's default sender when that already has a name", async () => {
    expect(
      await receiptSender("Example <info@example.org>", "Example Giving"),
    ).toBeUndefined();
  });

  it("the sender name in an email from the admin panel too", async () => {
    const { strapi } = strapiSendingFrom("info@example.org");
    const message = await campaignMessage(
      strapi,
      {
        to: "mari@example.org",
        subject: "Uudised",
        html: "<p>Uudised</p>",
        text: "Uudised",
        locale: "et",
        donorId: null,
        kind: "newsletter",
      },
      async () => ({
        logo: null,
        emailConfig: { senderName: "Example Giving" },
      }),
    );
    expect(message.from).toEqual({
      name: "Example Giving",
      address: "info@example.org",
    });
  });
});
