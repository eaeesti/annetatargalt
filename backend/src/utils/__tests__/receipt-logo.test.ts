import { describe, it, expect, vi } from "vitest";
import type { Core } from "@strapi/strapi";
import { sendEmail } from "../../emails";
import type { EmailRecipient } from "../../strapi-internals";
import { isRecord } from "../narrow";

describe("a receipt", () => {
  it("goes out without the logo when the logo can't be read", async () => {
    const send = vi.fn(async () => {});
    const error = vi.fn();
    // oxlint-disable-next-line typescript/consistent-type-assertions
    const strapi = {
      documents: () => ({
        findFirst: async () => {
          throw new Error("Connection reset");
        },
      }),
      plugin: () => ({ service: () => ({ send }) }),
      log: { error },
    } as unknown as Core.Strapi;

    await sendEmail(strapi, {
      recipient: { to: "mari@example.org" },
      template: { subject: "Aitäh", text: "Aitäh!", html: "<p>Aitäh!</p>" },
      data: {},
      locale: "et",
      emailConfig: {},
      donorId: null,
    });

    expect(send).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("Connection reset"),
    );
  });

  // Without one of ours, Brevo adds its own, whose one click stops every
  // email to the address, receipts included, without us knowing.
  describe("has an unsubscribe button", () => {
    async function headersOf(donorId: number | null) {
      const send = vi.fn(async (_recipient: EmailRecipient) => {});
      // oxlint-disable-next-line typescript/consistent-type-assertions
      const strapi = {
        documents: () => ({ findFirst: async () => null }),
        plugin: () => ({ service: () => ({ send }) }),
        config: { get: () => ["test-key"] },
        log: { error: vi.fn() },
      } as unknown as Core.Strapi;
      await sendEmail(strapi, {
        recipient: { to: "mari@example.org" },
        template: { subject: "Aitäh", text: "Aitäh!", html: "<p>Aitäh!</p>" },
        data: {},
        locale: "et",
        emailConfig: {},
        donorId,
      });
      return send.mock.calls[0]?.[0].headers;
    }

    it("that stops every email a donor can turn off, but not the receipts", async () => {
      expect(await headersOf(7)).toEqual({
        "List-Unsubscribe": expect.stringMatching(
          /\/api\/unsubscribe\?token=7\.[\w-]{22}&kind=all&locale=et>$/,
        ),
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      });
    });

    it("that stops nothing for someone else, opening the page for choosing emails", async () => {
      expect(await headersOf(null)).toEqual({
        "List-Unsubscribe": expect.stringMatching(
          /\/api\/email-settings\?locale=et>$/,
        ),
      });
    });
  });

  // The texts are the email config's, which editors write: Strapi's
  // sendTemplatedEmail ran their <% %> as JavaScript on the server.
  describe("written in the email config", () => {
    async function sent(
      template: { subject: string; text?: string; html?: string },
      data: Record<string, string> = {
        firstName: "Mari",
        firstNameHtml: "Mari &amp; Jaan",
      },
    ) {
      const send = vi.fn(async (_email: unknown) => {});
      // oxlint-disable-next-line typescript/consistent-type-assertions
      const strapi = {
        documents: () => ({ findFirst: async () => null }),
        plugin: () => ({ service: () => ({ send }) }),
        log: { error: vi.fn() },
      } as unknown as Core.Strapi;
      await sendEmail(strapi, {
        recipient: { to: "mari@example.org" },
        template,
        data,
        locale: "et",
        emailConfig: {},
        donorId: null,
      });
      const [email] = send.mock.calls[0] ?? [];
      return isRecord(email) ? email : {};
    }

    it("has its fields filled in", async () => {
      const email = await sent({
        subject: "Aitäh, <%= firstName %>",
        text: "Hea <%=firstName%>!",
        html: "<p>Hea <%= firstNameHtml %>!</p>",
      });
      expect(email.subject).toBe("Aitäh, Mari");
      expect(email.text).toContain("Hea Mari!");
      expect(email.html).toContain("<p>Hea Mari &amp; Jaan!</p>");
    });

    it("runs nothing in them", async () => {
      const email = await sent({
        subject: "<% throw new Error('ran') %>",
        text: "<%- process.env.HOME %>",
        html: "<p><% print(typeof process) %></p>",
      });
      expect(email.subject).toBe("<% throw new Error('ran') %>");
      expect(email.text).toContain("<%- process.env.HOME %>");
      expect(email.html).toContain("<p><% print(typeof process) %></p>");
    });

    // Strapi's email provider would send the text as HTML, as it is.
    it("escapes its text as the HTML when it has none", async () => {
      const email = await sent(
        { subject: "Aitäh", text: "Hea <%= firstName %>!\nAitäh!" },
        { firstName: '<a href="https://example.org">Mari</a> <%= x %>', x: "" },
      );
      expect(email.text).toContain(
        'Hea <a href="https://example.org">Mari</a> <%= x %>!',
      );
      expect(email.html).toContain(
        "<p>Hea &lt;a href=&quot;https://example.org&quot;&gt;Mari&lt;/a&gt; &lt;%= x %&gt;!</p>\n<p>Aitäh!</p>",
      );
      expect(email.html).not.toContain("<a href");
    });
  });
});
