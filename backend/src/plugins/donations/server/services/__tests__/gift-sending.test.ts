import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Core } from "@strapi/strapi";
import type { Gift } from "../../../../../db/schema";

const repo = vi.hoisted(() => ({
  claimDue: vi.fn(),
  markSent: vi.fn(),
  putBack: vi.fn(),
  markFailed: vi.fn(),
  findStaleEmails: vi.fn(),
  releaseStaleReminders: vi.fn(),
  claimReminder: vi.fn(),
  unclaimReminder: vi.fn(),
  forgetAddress: vi.fn(),
  settleExpired: vi.fn(),
  forgetUnpaid: vi.fn(),
  forgetDone: vi.fn(),
  tellOfCalls: vi.fn(),
  findByDonationId: vi.fn(),
  findById: vi.fn(),
  findCallsToMake: vi.fn(),
  findWrappers: vi.fn(),
}));
// The organizations Strapi has: none, unless a test says
const organizations = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());
const sendEmail = vi.hoisted(() => vi.fn());
const donors = vi.hoisted(() => ({ findById: vi.fn() }));
// The email config in Estonian, and in English
const emailConfig = vi.hoisted(() => {
  const config: { value: Record<string, string> | null } = { value: {} };
  return config;
});
const englishConfig = vi.hoisted(() => {
  const config: { value: Record<string, string> | null } = { value: null };
  return config;
});

/**
 * Every mock of the repository and the mail server as new, and the clock at
 * NOW: what the scheduler takes is stamped with the time it's taken.
 */
function resetMocks() {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  for (const mock of Object.values(repo)) mock.mockReset();
  repo.findStaleEmails.mockResolvedValue([]);
  repo.findWrappers.mockResolvedValue([]);
  organizations.mockReset();
  organizations.mockResolvedValue([]);
  send.mockReset();
  sendEmail.mockReset();
  donors.findById.mockReset();
  englishConfig.value = null;
}

vi.mock("../../../../../db/repositories", () => ({
  giftsRepository: repo,
  donorsRepository: donors,
  donationsRepository: {
    findByIdWithRelations: vi.fn(async (id: number) => ({
      id,
      amount: 3000,
      finalized: true,
      locale: "et",
      donorId: 5,
      organizationDonations: [{ organizationInternalId: "fund", amount: 3000 }],
    })),
  },
}));
vi.mock("../../../../../strapi-internals", () => ({
  emailService: () => ({ send }),
}));
vi.mock("../../../../../emails", async (original) => ({
  ...(await original<typeof import("../../../../../emails")>()),
  findEmailConfig: async (_strapi: unknown, locale: string) =>
    locale === "en" ? englishConfig.value : emailConfig.value,
  sendEmail,
  emailSender: () => "Team <team@example.com>",
  emailTokenSecret: () => "a-secret-for-the-tests",
  unsubscribeHeaders: () => ({}),
}));

import serviceFactory from "../gift";
import { BOX_VERSION } from "../../../../../utils/gift-email";
import { wrapperKey } from "../../../../../utils/gift-wrappers";
import {
  GIFT_WRAPPERS,
  giftWrapper,
  type GiftWrapper,
} from "../../../../../utils/gift-wrappers";
import { signedIdToken } from "../../../../../utils/signed-id";

const GLOBAL = {
  currency: "€",
  giftMinimumAmount: 5,
  giftChooseDays: 7,
  giftDefaultSplit: [
    { organizationInternalId: "fund", percent: 60 },
    { organizationInternalId: "climate", percent: 30 },
    { organizationInternalId: "us", percent: 10 },
  ],
};

const service = serviceFactory({
  // oxlint-disable-next-line typescript/consistent-type-assertions
  strapi: {
    documents: () => ({
      findFirst: async () => GLOBAL,
      findMany: organizations,
    }),
    log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  } as unknown as Core.Strapi,
});

// 10 December 2026, 12:00 in Tallinn
const NOW = new Date("2026-12-10T10:00:00.000Z");

const GIFT: Gift = {
  id: 7,
  donationId: 70,
  delivery: "email",
  recipientName: "Mari",
  senderName: "Jaan",
  recipientEmail: "mari@example.com",
  recipientPhone: null,
  replyTo: "jaan@example.com",
  message: "Häid pühi!",
  wrapper: giftWrapper("frost"),
  locale: "et",
  sendAt: NOW,
  chooser: "recipient",
  sendingAt: NOW,
  sentAt: null,
  attempts: 0,
  retryAt: null,
  failedAt: null,
  error: null,
  chooseBy: null,
  remindedAt: null,
  chosenAt: null,
  chosenBy: null,
  calledAt: null,
  notifiedAt: null,
  forgottenAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

/** A paper taken out of the papers since, as a gift made with it keeps it. */
const OLD_PAPER: GiftWrapper = {
  id: "tinsel",
  paper: "#123456",
  pattern: ["*  "],
  inks: { "*": "#fedcba" },
  ribbon: "#abcdef",
};

/** A mail server's refusal, as nodemailer has it. */
function smtpError(fields: Record<string, unknown>) {
  return Object.assign(new Error(String(fields.response ?? "error")), fields);
}

/** One go of the scheduler, with `gift` the only one due. */
async function sendOnly(gift: Gift, stopping = () => false) {
  repo.claimDue.mockResolvedValueOnce(gift).mockResolvedValue(undefined);
  await service.tick(NOW, stopping);
}

describe("sending a gift's email", () => {
  beforeEach(() => {
    resetMocks();
    emailConfig.value = {
      contactFormSubmissionRecipients: "team@example.org",
      giftSubject: "<%= donorName %> tegi sulle kingituse",
      giftHeading: "<%= recipientName %>, sulle on kingitus!",
      giftOpenText: "Ava see.",
      giftText: "Annetus läheb nii.",
      giftOpenButton: "Ava kingitus",
      giftReminderSubject: "Kingitus ootab",
      giftReminderText: "Vali kuni <%= date %>.",
    };
  });

  it("sends it, with replies to the donor's own address, and the recipient's time to choose", async () => {
    await sendOnly(GIFT);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "mari@example.com",
        replyTo: "jaan@example.com",
        subject: "Jaan tegi sulle kingituse",
      }),
    );
    expect(repo.markSent).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      new Date("2026-12-17T21:59:59.999Z"),
    );
  });

  it("draws the paper the gift was made with, though it's no longer offered", async () => {
    await sendOnly({ ...GIFT, wrapper: OLD_PAPER });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        html: expect.stringContaining(OLD_PAPER.paper),
      }),
    );
    // Its box drawn as that paper, as the box is drawn now
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        html: expect.stringContaining(
          `/api/gift/box/${BOX_VERSION}/${wrapperKey(OLD_PAPER)}"`,
        ),
      }),
    );
  });

  it("sends one the donor chose for without a time to choose", async () => {
    await sendOnly({ ...GIFT, chooser: "donor" });
    expect(repo.markSent).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      null,
    );
  });

  it("tries again later when the server surely didn't take it", async () => {
    send.mockRejectedValueOnce(
      smtpError({ responseCode: 421, response: "421 Try again later" }),
    );
    await sendOnly(GIFT);
    expect(repo.putBack).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      "421 Try again later",
    );
    expect(repo.markSent).not.toHaveBeenCalled();
  });

  it("fails one whose address is refused, keeping no address in the reason", async () => {
    send.mockRejectedValueOnce(
      smtpError({
        command: "RCPT TO",
        permanent: true,
        responseCode: 550,
        response: "550 <mari@example.com>: no such user",
      }),
    );
    repo.markFailed.mockResolvedValueOnce(true);
    await sendOnly(GIFT);
    expect(repo.markFailed).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      "550 <<address>>: no such user",
    );
    // The team is told, to tell the donor
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: "team@example.org",
        subject: "A gift's email couldn't be sent: donation #70",
        text: expect.stringContaining("550 <<address>>: no such user"),
      }),
    );
    // Which may be the donor's own fallback, not the default
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        text: expect.stringContaining("keeps the split it was given with"),
      }),
    );
  });

  it("tells the team when it's failed for good after its last try", async () => {
    repo.putBack.mockResolvedValueOnce(true);
    send.mockRejectedValueOnce(smtpError({ responseCode: 421 }));
    await sendOnly(GIFT);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({ to: "team@example.org" }),
    );
  });

  it("doesn't tell the team of one that's tried again", async () => {
    repo.putBack.mockResolvedValueOnce(false);
    send.mockRejectedValueOnce(smtpError({ responseCode: 421 }));
    await sendOnly(GIFT);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("tries again one that may have gone, or failed in a way it can't tell", async () => {
    send.mockRejectedValueOnce(new Error("Connection closed unexpectedly"));
    await sendOnly(GIFT);
    expect(repo.putBack).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      "Connection closed unexpectedly",
    );
    expect(repo.markSent).not.toHaveBeenCalled();
  });

  it("doesn't tell the team when another process took it meanwhile", async () => {
    repo.markFailed.mockResolvedValueOnce(false);
    send.mockRejectedValueOnce(
      smtpError({ command: "RCPT TO", permanent: true, responseCode: 550 }),
    );
    await sendOnly(GIFT);
    expect(repo.markFailed).toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("puts it back when the email can't be made, as without texts", async () => {
    emailConfig.value = null;
    await sendOnly(GIFT);
    expect(send).not.toHaveBeenCalled();
    expect(repo.putBack).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      "Email config not found",
    );
  });

  it("puts it back when its texts aren't written, rather than send it blank", async () => {
    emailConfig.value = { ...emailConfig.value, giftOpenButton: "" };
    await sendOnly(GIFT);
    expect(send).not.toHaveBeenCalled();
    expect(repo.putBack).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      "The gift email's texts aren't written",
    );
  });

  it("fails one without an address, telling the team", async () => {
    repo.markFailed.mockResolvedValueOnce(true);
    await sendOnly({ ...GIFT, recipientEmail: null });
    expect(repo.markFailed).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      NOW,
      "No address",
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ to: "team@example.org" }),
    );
  });

  it("takes nothing more once the process is stopping", async () => {
    await sendOnly(GIFT, () => true);
    expect(repo.claimDue).not.toHaveBeenCalled();
    expect(repo.claimReminder).not.toHaveBeenCalled();
    expect(repo.settleExpired).not.toHaveBeenCalled();
  });

  it("stamps each with the time it's taken, not when the go began", async () => {
    const later = new Date(NOW.getTime() + 20 * 60 * 1000);
    // Sending the first email takes 20 minutes
    send.mockImplementationOnce(async () => {
      vi.setSystemTime(later);
    });
    repo.claimDue.mockResolvedValueOnce(GIFT).mockResolvedValue(undefined);
    await service.tick(NOW);
    expect(repo.claimDue.mock.calls[0]?.[0]).toEqual(NOW);
    expect(repo.claimDue.mock.calls[1]?.[0]).toEqual(later);
    // Not the go's start for the next kind either
    expect(repo.claimReminder.mock.calls[0]?.[0]).toEqual(later);
    expect(repo.settleExpired.mock.calls[0]?.[0]).toEqual(later);
  });

  it("puts back what a stopped process left first", async () => {
    await sendOnly(GIFT);
    for (const putBack of [repo.findStaleEmails, repo.releaseStaleReminders]) {
      expect(putBack.mock.invocationCallOrder[0]).toBeLessThan(
        repo.claimDue.mock.invocationCallOrder[0] ?? 0,
      );
    }
  });

  it("counts an email a stopped process left as a try, the last told of", async () => {
    const stale = { ...GIFT, id: 8 };
    repo.findStaleEmails.mockResolvedValueOnce([stale]);
    repo.putBack.mockResolvedValueOnce(true);
    await service.tick(NOW);
    expect(repo.putBack).toHaveBeenCalledWith(
      stale,
      NOW,
      "Its sending stopped before it said how it went",
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "team@example.org",
        subject: "A gift's email couldn't be sent: donation #70",
      }),
    );
  });
});

describe("reminding a recipient", () => {
  const reminded = { ...GIFT, sentAt: NOW, chooseBy: NOW };

  beforeEach(() => {
    resetMocks();
    repo.findById.mockResolvedValue(reminded);
    emailConfig.value = {
      contactFormSubmissionRecipients: "team@example.org",
      giftReminderSubject: "Kingitus ootab",
      giftHeading: "<%= recipientName %>, sulle on kingitus!",
      giftReminderText: "Vali kuni <%= date %>.",
      giftOpenButton: "Ava kingitus",
    };
  });

  it("reminds in the daytime, and forgets the address after", async () => {
    repo.claimReminder.mockResolvedValueOnce(reminded);
    await service.tick(NOW);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Kingitus ootab",
        replyTo: "jaan@example.com",
      }),
    );
    expect(repo.forgetAddress).toHaveBeenCalledWith(7, NOW);
  });

  it("doesn't remind one who chose since it was taken", async () => {
    repo.claimReminder.mockResolvedValueOnce(reminded);
    repo.findById.mockResolvedValueOnce({ ...reminded, chosenAt: NOW });
    await service.tick(NOW);
    expect(send).not.toHaveBeenCalled();
    expect(repo.forgetAddress).not.toHaveBeenCalled();
  });

  it("doesn't remind anyone in the night", async () => {
    // 02:00 in Tallinn
    await service.tick(new Date("2026-12-10T00:00:00.000Z"));
    expect(repo.claimReminder).not.toHaveBeenCalled();
  });

  it("tries again a while later when the server surely didn't take it", async () => {
    repo.claimReminder.mockResolvedValueOnce(reminded);
    send.mockRejectedValueOnce(smtpError({ responseCode: 421 }));
    await service.tick(NOW);
    expect(repo.unclaimReminder).toHaveBeenCalledWith(
      7,
      new Date(NOW.getTime() + 15 * 60 * 1000),
    );
    expect(repo.forgetAddress).not.toHaveBeenCalled();
  });

  it("tries again a while later when it can't tell whether it went", async () => {
    repo.claimReminder.mockResolvedValueOnce(reminded);
    send.mockRejectedValueOnce(new Error("Connection closed unexpectedly"));
    await service.tick(NOW);
    expect(repo.unclaimReminder).toHaveBeenCalledWith(
      7,
      new Date(NOW.getTime() + 15 * 60 * 1000),
    );
    expect(repo.forgetAddress).not.toHaveBeenCalled();
  });

  it("tries again a while later when the reminder can't be made", async () => {
    repo.claimReminder.mockResolvedValueOnce(reminded);
    emailConfig.value = null;
    await service.tick(NOW);
    expect(send).not.toHaveBeenCalled();
    expect(repo.unclaimReminder).toHaveBeenCalledWith(
      7,
      new Date(NOW.getTime() + 15 * 60 * 1000),
    );
  });

  it("takes one at a time, and no more once the process is to stop", async () => {
    let stop = false;
    repo.claimReminder
      .mockResolvedValueOnce(reminded)
      .mockResolvedValueOnce({ ...reminded, id: 8 });
    send.mockImplementationOnce(async () => {
      stop = true;
    });
    await service.tick(NOW, () => stop);
    expect(send).toHaveBeenCalledTimes(1);
    expect(repo.forgetAddress).toHaveBeenCalledWith(7, NOW);
    expect(repo.claimReminder).toHaveBeenCalledTimes(1);
  });
});

describe("a gift made with a donation", () => {
  const gift = {
    delivery: "email",
    recipientName: "Mari",
    senderName: "Jaan",
    recipientEmail: "mari@example.org",
    wrapper: "frost",
    locale: "et",
    sendNow: true,
    chooser: "recipient",
  };

  it("has replies go to the address the donor typed", async () => {
    const prepared = await service.prepare(
      { type: "onetime", amount: 3000, email: " jaan@example.org ", gift },
      [],
      NOW,
    );
    expect(prepared.gift.replyTo).toBe("jaan@example.org");
  });

  it("keeps no address for replies to a call", async () => {
    const prepared = await service.prepare(
      {
        type: "onetime",
        amount: 3000,
        email: "jaan@example.org",
        gift: {
          ...gift,
          delivery: "call",
          recipientPhone: "+372 5123 4567",
          sendNow: false,
          sendDate: "2026-12-24",
        },
      },
      [{ organizationInternalId: "fund", amount: 3000 }],
      NOW,
    );
    expect(prepared.gift.replyTo).toBeNull();
  });

  it("goes the default way until its recipient chooses, unless the donor says", async () => {
    const prepared = await service.prepare(
      { type: "onetime", amount: 3000, email: "jaan@example.org", gift },
      [],
      NOW,
    );
    expect(prepared.amounts).toEqual([
      { organizationInternalId: "fund", amount: 1800 },
      { organizationInternalId: "climate", amount: 900 },
      { organizationInternalId: "us", amount: 300 },
    ]);
    const own = [{ organizationInternalId: "climate", amount: 3000 }];
    expect(
      (
        await service.prepare(
          { type: "onetime", amount: 3000, email: "jaan@example.org", gift },
          own,
          NOW,
        )
      ).amounts,
    ).toBe(own);
  });

  it("refuses a monthly one, and one under the smallest gift", async () => {
    await expect(
      service.prepare({ type: "recurring", amount: 3000, gift }, [], NOW),
    ).rejects.toThrow("one-off");
    await expect(
      service.prepare({ type: "onetime", amount: 499, gift }, [], NOW),
    ).rejects.toThrow("smallest");
    await expect(
      service.prepare({ type: "onetime", amount: 3000.5, gift }, [], NOW),
    ).rejects.toThrow("Invalid amount");
  });
});

describe("telling the team of calls", () => {
  /**
   * One go with `count` calls due: whether it said the team was told, as
   * the repository marks them told then.
   */
  async function tellOf(count: number) {
    let told: boolean | undefined;
    repo.tellOfCalls.mockImplementationOnce(
      async (_now: Date, tell: (count: number) => Promise<boolean>) => {
        told = await tell(count);
      },
    );
    await service.tick(NOW);
    return told;
  }

  beforeEach(() => {
    resetMocks();
    emailConfig.value = { contactFormSubmissionRecipients: "team@example.org" };
  });

  it("tells them in the morning of the day of calls, how many", async () => {
    expect(await tellOf(2)).toBe(true);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "team@example.org",
        subject: "Calls to make today: 2",
      }),
    );
  });

  it("tells them on the next go when it couldn't", async () => {
    send.mockRejectedValueOnce(smtpError({ responseCode: 421 }));
    expect(await tellOf(1)).toBe(false);
  });

  it("doesn't tell them again when only one of their addresses failed", async () => {
    emailConfig.value = {
      contactFormSubmissionRecipients: "team@example.org\nbroken@example.org",
    };
    send.mockResolvedValueOnce(undefined);
    send.mockRejectedValueOnce(smtpError({ responseCode: 421 }));
    expect(await tellOf(1)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("doesn't try every minute when there's nobody to tell", async () => {
    emailConfig.value = { contactFormSubmissionRecipients: "\n \n" };
    expect(await tellOf(1)).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("doesn't in the night", async () => {
    await service.tick(new Date("2026-12-10T00:00:00.000Z"));
    expect(repo.tellOfCalls).not.toHaveBeenCalled();
  });

  it("forgets what's done with on every go", async () => {
    await service.tick(new Date("2026-12-10T00:00:00.000Z"));
    expect(repo.forgetDone).toHaveBeenCalledWith(
      new Date("2026-12-10T00:00:00.000Z"),
      14 * 24 * 60 * 60 * 1000,
    );
  });
});

describe("the calls to make", () => {
  beforeEach(() => resetMocks());

  it("name the organizations in each call's language", async () => {
    organizations.mockImplementation(async ({ locale }: { locale: string }) => [
      { internalId: "fund", title: locale === "en" ? "The Fund" : "Fond" },
    ]);
    const call = (id: number, locale: string) => ({
      id,
      sendAt: NOW,
      recipientName: "Mari",
      senderName: "Jaan",
      recipientPhone: "+372 5123 4567",
      message: null,
      locale,
      donation: {
        id: 70,
        amount: 3000,
        donor: null,
        organizationDonations: [
          { organizationInternalId: "fund", amount: 3000 },
        ],
      },
    });
    repo.findCallsToMake.mockResolvedValueOnce([call(1, "et"), call(2, "en")]);
    const calls = await service.callsToMake();
    expect(calls.map(({ split }) => split[0]?.title)).toEqual([
      "Fond",
      "The Fund",
    ]);
  });
});

describe("a gift's page", () => {
  const token = signedIdToken("gift", 7, "a-secret-for-the-tests");

  beforeEach(() => resetMocks());

  it("is gone once what's personal in it was deleted", async () => {
    repo.findById.mockResolvedValueOnce({ ...GIFT, forgottenAt: NOW });
    expect(await service.open(token, NOW)).toBe("gone");
  });

  it("is none for a token that isn't a gift's", async () => {
    expect(await service.open("7.forged", NOW)).toBeNull();
    expect(repo.findById).not.toHaveBeenCalled();
  });

  it("has the paper the gift was made with, though it's no longer offered", async () => {
    repo.findById.mockResolvedValueOnce({ ...GIFT, wrapper: OLD_PAPER });
    expect(await service.open(token, NOW)).toMatchObject({
      wrapper: OLD_PAPER,
    });
  });
});

describe("the gift form's preview", () => {
  beforeEach(() => {
    resetMocks();
    emailConfig.value = {
      giftSubject: "<%= donorName %> tegi sulle kingituse",
      giftHeading: "<%= recipientName %>, sulle on kingitus!",
      giftOpenText: "Ava see.",
      giftOpenButton: "Ava kingitus",
    };
  });

  it("has every paper's box when asked, to switch to without asking again", async () => {
    const gift = { wrapper: "frost", chooser: "recipient" };
    const { html, boxes } = await service.preview({ gift, boxes: true });
    expect(Object.keys(boxes ?? {})).toEqual(GIFT_WRAPPERS.map(({ id }) => id));
    // The email's own box is marked, and is the paper's asked for
    expect(html).toContain(
      `<div data-preview="box" data-paper="frost">${boxes?.frost}</div>`,
    );
    expect(boxes?.kraft).toContain(giftWrapper("kraft").paper);
    // Not again: they're the same every time
    expect(await service.preview({ gift })).not.toHaveProperty("boxes");
  });
});

describe("the gift form's options", () => {
  beforeEach(() => resetMocks());

  it("have the site draw bows in the colours of papers gifts still have", async () => {
    repo.findWrappers.mockResolvedValueOnce([giftWrapper("frost"), OLD_PAPER]);
    const { ribbons } = await service.options();
    expect(ribbons).toEqual([
      ...GIFT_WRAPPERS.map(({ ribbon }) => ribbon),
      OLD_PAPER.ribbon,
    ]);
  });

  it("have the site draw the papers offered and those gifts still have, by key", async () => {
    repo.findWrappers.mockResolvedValueOnce([giftWrapper("frost"), OLD_PAPER]);
    const { boxes } = await service.options();
    // The papers offered first, in their order, each once
    expect(boxes).toEqual([
      ...GIFT_WRAPPERS.map((wrapper) => ({
        key: wrapperKey(wrapper),
        wrapper,
      })),
      { key: wrapperKey(OLD_PAPER), wrapper: OLD_PAPER },
    ]);
  });
});

describe("the thank-you page's line on when a gift goes", () => {
  beforeEach(() => {
    resetMocks();
    emailConfig.value = {
      giftDeliveryNowText: "<%= recipientName %> gets it now.",
      giftDeliveryLaterText:
        "<%= recipientName %> gets it on <%= date %> at <%= time %> and has <%= chooseDays %> days.",
    };
  });

  it("says it as the receipt did, after its time has come too", async () => {
    const later = { ...GIFT, sendAt: new Date("2026-12-12T10:00:00.000Z") };
    vi.setSystemTime(new Date("2026-12-13T10:00:00.000Z"));
    expect(await service.delivery(later, "et")).toBe(
      `${GIFT.recipientName} gets it on 12.12.2026 at 12:00 and has 7 days.`,
    );
  });

  it("says now for one made to go now", async () => {
    expect(await service.delivery(GIFT, "et")).toBe(
      `${GIFT.recipientName} gets it now.`,
    );
  });

  it("says nothing once the gift's names are forgotten", async () => {
    const forgotten = { ...GIFT, recipientName: "", forgottenAt: NOW };
    expect(await service.delivery(forgotten, "et")).toBe("");
  });
});

describe("a recipient whose time ran out", () => {
  const expired = { ...GIFT, chooseBy: NOW, recipientEmail: null };

  beforeEach(() => {
    resetMocks();
    donors.findById.mockResolvedValue({
      id: 5,
      email: "jaan@example.org",
      firstName: "Jaan",
      lastName: "Juur",
    });
    emailConfig.value = {
      giftDefaultedSubject: "Kingitus läks soovituse järgi",
      giftDefaultedText: "<%= summary %>",
    };
  });

  it("has the gift settled, and its donor told, in the daytime", async () => {
    repo.settleExpired.mockResolvedValueOnce(expired);
    await service.tick(NOW);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("stays settled when its donor's email doesn't go, and the next is told", async () => {
    repo.settleExpired
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce({ ...expired, id: 8 });
    sendEmail.mockRejectedValueOnce(smtpError({ responseCode: 421 }));
    await service.tick(NOW);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(repo.settleExpired).toHaveBeenCalledTimes(3);
  });

  it("waits for the morning", async () => {
    await service.tick(new Date("2026-12-10T00:00:00.000Z"));
    expect(repo.settleExpired).not.toHaveBeenCalled();
  });
});

describe("a gift's payment", () => {
  beforeEach(() => {
    resetMocks();
    emailConfig.value = { contactFormSubmissionRecipients: "team@example.org" };
  });

  it("after the gift was given up on is a donation like any other, and the team is told", async () => {
    repo.findByDonationId.mockResolvedValueOnce({ ...GIFT, forgottenAt: NOW });
    expect(await service.afterPaid(70)).toBe(false);
    expect(repo.claimDue).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "team@example.org",
        subject: expect.stringContaining("donation #70"),
      }),
    );
  });

  it("keeps its receipt when the gift can't be sent at once", async () => {
    emailConfig.value = {
      ...emailConfig.value,
      giftConfirmationSubject: "Kingitus on teel",
      giftConfirmationText: "Aitäh!",
    };
    donors.findById.mockResolvedValueOnce({ id: 5, email: "jaan@example.com" });
    repo.findByDonationId.mockResolvedValueOnce(GIFT);
    repo.claimDue.mockRejectedValueOnce(new Error("connection lost"));
    // The receipt went: the usual one isn't to go as well
    expect(await service.afterPaid(70)).toBe(true);
    expect(sendEmail).toHaveBeenCalled();
  });

  it("has a receipt without the split its recipient may still change", async () => {
    emailConfig.value = {
      ...emailConfig.value,
      giftConfirmationSubject: "Kingitus on teel",
      giftConfirmationText: "Aitäh! <%= split %>",
      giftSummaryTitle: "Annetus jaguneb nii:",
    };
    donors.findById.mockResolvedValue({ id: 5, email: "jaan@example.com" });
    repo.findByDonationId.mockResolvedValueOnce(GIFT);
    await service.afterPaid(70);
    expect(sendEmail).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({ split: "", splitHtml: "" }),
      }),
    );
    // One the donor chose for has it
    repo.findByDonationId.mockResolvedValueOnce({ ...GIFT, chooser: "donor" });
    await service.afterPaid(70);
    expect(sendEmail).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({
          split: expect.stringContaining("Annetus jaguneb nii:\n"),
        }),
      }),
    );
  });
});

describe("a gift's email in a language whose texts aren't written", () => {
  beforeEach(() => {
    resetMocks();
    emailConfig.value = {
      giftSubject: "<%= donorName %> tegi sulle kingituse",
      giftHeading: "<%= recipientName %>, sulle on kingitus!",
      giftOpenText: "Ava see.",
      giftOpenButton: "Ava kingitus",
    };
    englishConfig.value = {
      giftSubject: "",
      giftHeading: "Hi <%= recipientName %>!",
    };
  });

  it("has the Estonian texts where the English are missing", async () => {
    await sendOnly({ ...GIFT, locale: "en" });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Jaan tegi sulle kingituse",
        html: expect.stringContaining("Ava kingitus"),
      }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ html: expect.stringContaining("Hi Mari!") }),
    );
  });
});
