/**
 * Integration tests for GiftsRepository: a gift's email from being due to
 * sent, tried again or failed, the reminder, the recipient's choice or the
 * default once their time runs out, calls, forgetting what's personal; and
 * gifts in transfers, where one whose recipient may still choose waits.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../client";
import { donations, organizationDonations } from "../../schema";
import {
  giftsRepository,
  MAX_ATTEMPTS,
  STALE_CLAIM_MS,
} from "../gifts.repository";
import { donationsRepository } from "../donations.repository";
import { donationTransfersRepository } from "../donation-transfers.repository";
import {
  cleanDatabase,
  createTestDonation,
  createTestDonationTransfer,
  createTestGift,
  createTestOrganizationDonation,
} from "../../__tests__/test-db-helper";
import { giftWrapper } from "../../../utils/gift-wrappers";

const NOW = new Date("2026-12-10T10:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(NOW.getTime() + ms);

async function reload(id: number) {
  const gift = await giftsRepository.findById(id);
  if (!gift) throw new Error(`No gift ${id}`);
  return gift;
}

async function splitOf(donationId: number) {
  const rows = await db
    .select()
    .from(organizationDonations)
    .where(eq(organizationDonations.donationId, donationId));
  return rows
    .map(({ organizationInternalId, amount }) => [
      organizationInternalId,
      amount,
    ])
    .sort();
}

/** A gift whose email went out, its recipient to choose until `chooseBy`. */
async function sentGift(chooseBy: Date, extra = {}) {
  return createTestGift({
    sendAt: at(-3 * DAY),
    sendingAt: at(-3 * DAY),
    sentAt: at(-3 * DAY),
    chooseBy,
    ...extra,
  });
}

describe("GiftsRepository", () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  describe("claimDue", () => {
    it("takes a paid email whose time has come, once", async () => {
      const gift = await createTestGift({ sendAt: at(-MINUTE) });
      const claimed = await giftsRepository.claimDue(NOW);
      expect(claimed?.id).toBe(gift.id);
      expect(claimed?.sendingAt).toEqual(NOW);
      expect(await giftsRepository.claimDue(NOW)).toBeUndefined();
    });

    it("leaves one unpaid, not due, a call, or waiting to be tried again", async () => {
      const unpaid = await createTestDonation({ finalized: false });
      await createTestGift({ donationId: unpaid.id, sendAt: at(-MINUTE) });
      await createTestGift({ sendAt: at(MINUTE) });
      await createTestGift({
        delivery: "call",
        recipientEmail: null,
        recipientPhone: "+37251234567",
        chooser: "donor",
        sendAt: at(-DAY),
      });
      await createTestGift({
        sendAt: at(-MINUTE),
        attempts: 1,
        retryAt: at(MINUTE),
      });
      await createTestGift({ sendAt: at(-MINUTE), failedAt: at(-MINUTE) });
      await createTestGift({ sendAt: at(-MINUTE), forgottenAt: at(-MINUTE) });
      expect(await giftsRepository.claimDue(NOW)).toBeUndefined();
    });

    it("takes the one asked for, or the longest due first", async () => {
      const first = await createTestGift({ sendAt: at(-2 * MINUTE) });
      const asked = await createTestGift({ sendAt: at(-MINUTE) });
      expect(
        (await giftsRepository.claimDue(NOW, { giftId: asked.id }))?.id,
      ).toBe(asked.id);
      expect((await giftsRepository.claimDue(NOW))?.id).toBe(first.id);
    });
  });

  describe("markSent", () => {
    it("keeps the addresses while the recipient may still choose", async () => {
      const gift = await createTestGift();
      const chooseBy = at(7 * DAY);
      await giftsRepository.markSent(gift, NOW, chooseBy);
      expect(await reload(gift.id)).toMatchObject({
        sentAt: NOW,
        chooseBy,
        recipientEmail: "mari@example.com",
        replyTo: "jaan@example.com",
      });
    });

    it("forgets them when the donor chose where it goes", async () => {
      const gift = await createTestGift({ chooser: "donor" });
      await giftsRepository.markSent(gift, NOW, null);
      expect(await reload(gift.id)).toMatchObject({
        sentAt: NOW,
        chooseBy: null,
        recipientEmail: null,
        replyTo: null,
      });
    });
  });

  describe("putBack", () => {
    it("tries again after longer each time, and fails after the last", async () => {
      const gift = await createTestGift({ sendAt: at(-MINUTE) });
      const waits: number[] = [];
      let now = NOW;
      for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
        const taken = await giftsRepository.claimDue(now);
        expect(taken?.id).toBe(gift.id);
        if (!taken) return;
        expect(
          await giftsRepository.putBack(taken, now, "421 try again later"),
        ).toBe(false);
        const back = await reload(gift.id);
        expect(back).toMatchObject({
          attempts: attempt,
          sendingAt: null,
          failedAt: null,
          error: "421 try again later",
        });
        if (!back.retryAt) throw new Error("No time to try again");
        waits.push(back.retryAt.getTime() - now.getTime());
        expect(
          await giftsRepository.claimDue(new Date(back.retryAt.getTime() - 1)),
        ).toBeUndefined();
        now = back.retryAt;
      }
      // Soon, then every hour, for over three days
      expect(waits).toEqual([
        MINUTE,
        15 * MINUTE,
        ...Array<number>(MAX_ATTEMPTS - 3).fill(HOUR),
      ]);
      expect(waits.reduce((sum, wait) => sum + wait, 0)).toBeGreaterThan(
        3 * DAY,
      );

      const last = await giftsRepository.claimDue(now);
      expect(last?.id).toBe(gift.id);
      if (!last) return;
      expect(
        await giftsRepository.putBack(last, now, "421 try again later"),
      ).toBe(true);
      expect(await reload(gift.id)).toMatchObject({
        attempts: MAX_ATTEMPTS,
        failedAt: now,
        recipientEmail: null,
        replyTo: null,
        chosenAt: now,
        chosenBy: "default",
      });
    });
  });

  describe("markFailed", () => {
    it("settles a gift its recipient was to choose for, so it isn't held back", async () => {
      const gift = await createTestGift();
      expect(
        await giftsRepository.markFailed(gift, NOW, "550 no such user"),
      ).toBe(true);
      expect(await reload(gift.id)).toMatchObject({
        failedAt: NOW,
        error: "550 no such user",
        attempts: 1,
        recipientEmail: null,
        replyTo: null,
        chosenAt: NOW,
        chosenBy: "default",
      });
    });

    it("leaves one the donor chose for as it was chosen", async () => {
      const gift = await createTestGift({ chooser: "donor" });
      await giftsRepository.markFailed(gift, NOW, "550 no such user");
      expect(await reload(gift.id)).toMatchObject({
        failedAt: NOW,
        chosenAt: null,
        chosenBy: null,
      });
    });
  });

  describe("a late answer", () => {
    it("from a process whose email was taken again changes nothing", async () => {
      const gift = await createTestGift({ sendAt: at(-HOUR) });
      // Taken, and stuck long enough to be let go and taken by another
      const first = await giftsRepository.claimDue(at(-20 * MINUTE));
      if (!first) throw new Error("Not taken");
      const [stale] = await giftsRepository.findStaleEmails(NOW);
      expect(stale?.id).toBe(gift.id);
      if (!stale) return;
      await giftsRepository.putBack(stale, NOW, "Stopped");
      const second = await giftsRepository.claimDue(at(MINUTE));
      expect(second?.id).toBe(gift.id);
      if (!second) return;
      const chooseBy = at(7 * DAY);
      await giftsRepository.markSent(second, at(MINUTE), chooseBy);

      // The first process's send fails after all
      expect(await giftsRepository.markFailed(first, NOW, "550")).toBe(false);
      expect(await giftsRepository.putBack(first, NOW, "421")).toBe(false);
      await giftsRepository.markSent(first, at(2 * MINUTE), null);
      expect(await reload(gift.id)).toMatchObject({
        sentAt: at(MINUTE),
        chooseBy,
        failedAt: null,
        attempts: 1,
        chosenAt: null,
        recipientEmail: "mari@example.com",
      });
    });
  });

  describe("a stale put-back", () => {
    it("of an email its own process sent meanwhile changes nothing", async () => {
      const gift = await createTestGift({ sendAt: at(-HOUR) });
      const taken = await giftsRepository.claimDue(at(-20 * MINUTE));
      if (!taken) throw new Error("Not taken");
      // Another process finds it stale as the one that took it sends it
      const [stale] = await giftsRepository.findStaleEmails(NOW);
      expect(stale?.id).toBe(gift.id);
      if (!stale) return;
      await giftsRepository.markSent(taken, NOW, null);
      expect(await giftsRepository.putBack(stale, NOW, "Stopped")).toBe(false);
      expect(await giftsRepository.markFailed(stale, NOW, "Stopped")).toBe(
        false,
      );
      expect(await reload(gift.id)).toMatchObject({
        sentAt: NOW,
        failedAt: null,
        retryAt: null,
        attempts: 0,
      });
    });
  });

  describe("what a stopped process left taken", () => {
    it("is an email taken long ago and never finished, put back as a try", async () => {
      const stale = await createTestGift({
        sendAt: at(-HOUR),
        sendingAt: new Date(NOW.getTime() - STALE_CLAIM_MS - MINUTE),
      });
      const recent = await createTestGift({
        sendAt: at(-HOUR),
        sendingAt: at(-MINUTE),
      });
      const sent = await createTestGift({
        sendAt: at(-HOUR),
        sendingAt: at(-HOUR),
        sentAt: at(-HOUR),
      });
      const found = await giftsRepository.findStaleEmails(NOW);
      expect(found.map(({ id }) => id)).toEqual([stale.id]);
      const [taken] = found;
      if (!taken) return;
      expect(await giftsRepository.putBack(taken, NOW, "Stopped")).toBe(false);
      expect(await reload(stale.id)).toMatchObject({
        sendingAt: null,
        attempts: 1,
        retryAt: at(MINUTE),
      });
      expect((await reload(recent.id)).sendingAt).toEqual(at(-MINUTE));
      expect((await reload(sent.id)).sendingAt).toEqual(at(-HOUR));
      expect((await giftsRepository.claimDue(at(MINUTE)))?.id).toBe(stale.id);
    });

    it("puts back a reminder taken long ago and never finished", async () => {
      const taken = new Date(NOW.getTime() - STALE_CLAIM_MS - MINUTE);
      const stale = await sentGift(at(DAY), { remindedAt: taken });
      // Sent: its address was forgotten after it
      const reminded = await sentGift(at(DAY), {
        remindedAt: taken,
        recipientEmail: null,
      });
      const recent = await sentGift(at(DAY), { remindedAt: at(-MINUTE) });
      expect(await giftsRepository.releaseStaleReminders(NOW)).toBe(1);
      expect((await reload(stale.id)).remindedAt).toBeNull();
      expect((await reload(reminded.id)).remindedAt).toEqual(taken);
      expect((await reload(recent.id)).remindedAt).toEqual(at(-MINUTE));
      expect((await giftsRepository.claimReminder(NOW, 2 * DAY))?.id).toBe(
        stale.id,
      );
    });
  });

  describe("reminders", () => {
    it("takes those whose email came on an earlier day and whose time runs out soon, each once", async () => {
      const due = await sentGift(at(DAY));
      await sentGift(at(DAY), { sentAt: at(-HOUR) });
      await sentGift(at(5 * DAY));
      await sentGift(at(DAY), { chosenAt: at(-HOUR), chosenBy: "recipient" });
      await sentGift(at(DAY), { recipientEmail: null });
      await sentGift(at(-MINUTE));

      const reminded = await giftsRepository.claimReminder(NOW, 2 * DAY);
      expect(reminded).toMatchObject({ id: due.id, remindedAt: NOW });
      expect(await giftsRepository.claimReminder(NOW, 2 * DAY)).toBeUndefined();
    });

    it("goes the day after the email, however late that came", async () => {
      // NOW is 12:00 in Tallinn on 10 December. Sent at 21:30 the evening
      // before, with a day to choose: until the end of the 10th.
      const lateYesterday = await sentGift(
        new Date("2026-12-10T21:59:59.999Z"),
        { sentAt: new Date("2026-12-09T19:30:00.000Z") },
      );
      // Sent at 08:00 today: not today
      await sentGift(new Date("2026-12-11T21:59:59.999Z"), {
        sentAt: new Date("2026-12-10T06:00:00.000Z"),
      });
      expect((await giftsRepository.claimReminder(NOW, 2 * DAY))?.id).toBe(
        lateYesterday.id,
      );
      expect(await giftsRepository.claimReminder(NOW, 2 * DAY)).toBeUndefined();
    });

    it("takes one at a time, the soonest to run out first", async () => {
      const later = await sentGift(at(DAY + HOUR));
      const sooner = await sentGift(at(DAY));
      expect((await giftsRepository.claimReminder(NOW, 2 * DAY))?.id).toBe(
        sooner.id,
      );
      expect((await giftsRepository.claimReminder(NOW, 2 * DAY))?.id).toBe(
        later.id,
      );
    });

    it("can be taken again if it didn't go, and forgets the addresses once it has", async () => {
      const gift = await sentGift(at(DAY));
      await giftsRepository.claimReminder(NOW, 2 * DAY);
      // Tried again a while later
      await giftsRepository.unclaimReminder(gift.id, at(15 * MINUTE));
      expect(await giftsRepository.claimReminder(NOW, 2 * DAY)).toBeUndefined();
      const later = at(15 * MINUTE);
      expect((await giftsRepository.claimReminder(later, 2 * DAY))?.id).toBe(
        gift.id,
      );
      await giftsRepository.forgetAddress(gift.id, NOW);
      expect(await reload(gift.id)).toMatchObject({
        recipientEmail: null,
        replyTo: null,
        chosenAt: null,
      });
    });
  });

  describe("settleExpired", () => {
    it("settles those whose time ran out with the split they have, one at a time", async () => {
      const expired = await sentGift(at(-MINUTE));
      const earlier = await sentGift(at(-HOUR));
      const open = await sentGift(at(MINUTE));
      await createTestGift({ chooser: "donor", sentAt: at(-DAY) });

      expect((await giftsRepository.settleExpired(NOW))?.id).toBe(earlier.id);
      expect((await giftsRepository.settleExpired(NOW))?.id).toBe(expired.id);
      expect(await reload(expired.id)).toMatchObject({
        chosenAt: NOW,
        chosenBy: "default",
        recipientEmail: null,
        replyTo: null,
      });
      expect((await reload(open.id)).chosenAt).toBeNull();
      expect(await giftsRepository.settleExpired(NOW)).toBeUndefined();
    });
  });

  describe("forgetUnpaid", () => {
    it("forgets what's personal in a gift left unpaid for a week", async () => {
      const unpaid = async (createdAt: Date) =>
        createTestGift({
          donationId: (await createTestDonation({ finalized: false })).id,
          message: "Häid pühi!",
          createdAt,
        });
      const abandoned = await unpaid(at(-8 * DAY));
      const recent = await unpaid(at(-DAY));
      const paid = await createTestGift({
        message: "Häid pühi!",
        createdAt: at(-8 * DAY),
      });

      await giftsRepository.forgetUnpaid(NOW, 7 * DAY);
      // Given up on: paid later, it's a donation like any other
      expect(await reload(abandoned.id)).toMatchObject({
        recipientName: "",
        senderName: "",
        recipientEmail: null,
        recipientPhone: null,
        replyTo: null,
        message: null,
        forgottenAt: NOW,
        chosenAt: NOW,
        chosenBy: "default",
      });
      expect(await reload(recent.id)).toMatchObject({
        recipientName: "Mari",
        recipientEmail: "mari@example.com",
        message: "Häid pühi!",
      });
      expect(await reload(paid.id)).toMatchObject({
        recipientName: "Mari",
        message: "Häid pühi!",
      });
    });
  });

  describe("choose", () => {
    async function withDefaultSplit(chooseBy: Date) {
      const donation = await createTestDonation({ amount: 1000 });
      for (const [organizationInternalId, amount] of [
        ["fund", 600],
        ["climate", 300],
        ["us", 100],
      ] as const) {
        await createTestOrganizationDonation({
          donationId: donation.id,
          organizationInternalId,
          amount,
        });
      }
      const gift = await sentGift(chooseBy, { donationId: donation.id });
      return { donation, gift };
    }

    it("puts the recipient's split in place of the default one", async () => {
      const { donation, gift } = await withDefaultSplit(at(DAY));
      const chosen = await giftsRepository.choose(gift.id, NOW, [
        { organizationInternalId: "climate", amount: 700 },
        { organizationInternalId: "us", amount: 300 },
      ]);
      expect(chosen).toBe(true);
      expect(await splitOf(donation.id)).toEqual([
        ["climate", 700],
        ["us", 300],
      ]);
      expect(await reload(gift.id)).toMatchObject({
        chosenAt: NOW,
        chosenBy: "recipient",
        recipientEmail: null,
        replyTo: null,
      });
    });

    it("refuses after their time, a second time, and once it's on a transfer", async () => {
      const split = [{ organizationInternalId: "climate", amount: 1000 }];
      const late = await withDefaultSplit(at(-MINUTE));
      expect(await giftsRepository.choose(late.gift.id, NOW, split)).toBe(
        false,
      );
      expect(await splitOf(late.donation.id)).toHaveLength(3);

      const twice = await withDefaultSplit(at(DAY));
      expect(await giftsRepository.choose(twice.gift.id, NOW, split)).toBe(
        true,
      );
      expect(
        await giftsRepository.choose(twice.gift.id, NOW, [
          { organizationInternalId: "us", amount: 1000 },
        ]),
      ).toBe(false);
      expect(await splitOf(twice.donation.id)).toEqual([["climate", 1000]]);

      const moved = await withDefaultSplit(at(DAY));
      const transfer = await createTestDonationTransfer();
      await db
        .update(donations)
        .set({ donationTransferId: transfer.id })
        .where(eq(donations.id, moved.donation.id));
      expect(await giftsRepository.choose(moved.gift.id, NOW, split)).toBe(
        false,
      );
    });
  });

  describe("calls", () => {
    const call = async (sendAt: Date, extra = {}) =>
      createTestGift({
        delivery: "call",
        recipientEmail: null,
        recipientPhone: "+37251234567",
        replyTo: null,
        wrapper: null,
        chooser: "donor",
        sendAt,
        ...extra,
      });

    it("lists paid calls not made yet, by day; one made leaves with its number", async () => {
      const later = await call(at(2 * DAY));
      const today = await call(at(-HOUR));
      await call(at(-HOUR), {
        donationId: (await createTestDonation({ finalized: false })).id,
      });
      await call(at(-DAY), { calledAt: at(-HOUR), recipientPhone: null });
      await call(at(-HOUR), { forgottenAt: at(-MINUTE), recipientPhone: null });

      const calls = await giftsRepository.findCallsToMake();
      expect(calls.map(({ id }) => id)).toEqual([today.id, later.id]);

      expect(await giftsRepository.markCalled(today.id, NOW)).toBe(true);
      expect(await reload(today.id)).toMatchObject({
        calledAt: NOW,
        recipientPhone: null,
      });
      expect(await giftsRepository.markCalled(today.id, NOW)).toBe(false);
      const email = await createTestGift();
      expect(await giftsRepository.markCalled(email.id, NOW)).toBe(false);
    });

    it("tells the team of each call once its day has come", async () => {
      const today = await call(at(-HOUR));
      await call(at(DAY));
      await call(at(-HOUR), {
        donationId: (await createTestDonation({ finalized: false })).id,
      });
      await call(at(-HOUR), { calledAt: at(-MINUTE) });

      // Not told after all: told on the next go
      const told: number[] = [];
      await giftsRepository.tellOfCalls(NOW, async (count) => {
        told.push(count);
        return false;
      });
      expect((await reload(today.id)).notifiedAt).toBeNull();
      await giftsRepository.tellOfCalls(NOW, async (count) => {
        told.push(count);
        return true;
      });
      expect((await reload(today.id)).notifiedAt).toEqual(NOW);
      // And not again
      await giftsRepository.tellOfCalls(NOW, async (count) => {
        told.push(count);
        return true;
      });
      expect(told).toEqual([1, 1]);
    });

    it("leaves the calls to a later go when its process stops while telling", async () => {
      const today = await call(at(-HOUR));
      await expect(
        giftsRepository.tellOfCalls(NOW, async () => {
          throw new Error("Stopped");
        }),
      ).rejects.toThrow("Stopped");
      expect((await reload(today.id)).notifiedAt).toBeNull();
    });

    it("lets the team mark a call made while they're being told of it", async () => {
      const today = await call(at(-HOUR));
      await giftsRepository.tellOfCalls(NOW, async () => {
        expect(await giftsRepository.markCalled(today.id, NOW)).toBe(true);
        return true;
      });
      expect(await reload(today.id)).toMatchObject({
        calledAt: NOW,
        notifiedAt: NOW,
      });
    });

    it("isn't told twice by two processes at once", async () => {
      await call(at(-HOUR));
      let other: number | undefined;
      await giftsRepository.tellOfCalls(NOW, async () => {
        // Another process looks while this one tells
        await giftsRepository.tellOfCalls(NOW, async (count) => {
          other = count;
          return true;
        });
        return true;
      });
      expect(other).toBeUndefined();
    });
  });

  describe("forgetDone", () => {
    it("forgets what's personal two weeks after a gift is done with", async () => {
      const old = at(-15 * DAY);
      const recent = at(-DAY);
      const call = { delivery: "call", recipientEmail: null, chooser: "donor" };
      const done = [
        await sentGift(old, {
          chosenAt: old,
          chosenBy: "recipient",
          message: "Häid pühi!",
        }),
        await createTestGift({ chooser: "donor", sentAt: old }),
        await createTestGift({ chooser: "donor", failedAt: old }),
        await createTestGift({
          ...call,
          recipientPhone: "+37251234567",
          sendAt: old,
          calledAt: old,
        }),
        // Never made, its day long gone
        await createTestGift({
          ...call,
          recipientPhone: "+37251234567",
          sendAt: old,
        }),
      ];
      const notYet = [
        await sentGift(recent, { chosenAt: recent, chosenBy: "recipient" }),
        await sentGift(at(DAY)),
        await createTestGift({
          ...call,
          recipientPhone: "+37251234567",
          sendAt: at(DAY),
        }),
      ];

      expect(await giftsRepository.forgetDone(NOW, 14 * DAY)).toBe(done.length);
      for (const gift of done) {
        expect(await reload(gift.id)).toMatchObject({
          recipientName: "",
          senderName: "",
          message: null,
          recipientEmail: null,
          recipientPhone: null,
          replyTo: null,
          forgottenAt: NOW,
        });
      }
      for (const gift of notYet) {
        expect(await reload(gift.id)).toMatchObject({
          recipientName: "Mari",
          forgottenAt: null,
        });
      }
      expect(await giftsRepository.forgetDone(NOW, 14 * DAY)).toBe(0);
    });
  });

  describe("papers", () => {
    it("keeps the paper a gift was made with, and names each paper once", async () => {
      // A paper taken out of the papers since
      const old = { ...giftWrapper("frost"), id: "tinsel", ribbon: "#abcdef" };
      const gift = await createTestGift({ wrapper: old });
      await createTestGift({ wrapper: giftWrapper("frost") });
      await createTestGift({ wrapper: giftWrapper("frost") });
      await createTestGift({
        delivery: "call",
        recipientEmail: null,
        recipientPhone: "+37251234567",
        wrapper: null,
        chooser: "donor",
      });
      expect((await reload(gift.id)).wrapper).toEqual(old);
      const byId = (a: { id: string }, b: { id: string }) =>
        a.id < b.id ? -1 : 1;
      expect((await giftsRepository.findWrappers()).sort(byId)).toEqual(
        [giftWrapper("frost"), old].sort(byId),
      );
    });
  });
});

describe("gifts in transfers", () => {
  beforeEach(async () => {
    await cleanDatabase();
  });

  /** A paid donation of €10 on a day, to one organization. */
  async function donationOn(datetime: Date) {
    const donation = await createTestDonation({ amount: 1000, datetime });
    await createTestOrganizationDonation({
      donationId: donation.id,
      organizationInternalId: "fund",
      amount: 1000,
    });
    return donation;
  }

  it("keeps a gift its recipient may still choose for off a round", async () => {
    const open = await donationOn(at(-DAY));
    await sentGift(at(DAY), { donationId: open.id });
    const donorChose = await donationOn(at(-DAY));
    await createTestGift({ donationId: donorChose.id, chooser: "donor" });
    const transfer = await createTestDonationTransfer();

    const assigned = await donationsRepository.assignToTransfer(
      [open.id, donorChose.id],
      transfer.id,
    );
    expect(assigned.conflicting).toEqual([open.id]);

    expect(await donationsRepository.setTransfer(open.id, transfer.id)).toEqual(
      { ok: false, reason: "awaiting-gift-choice" },
    );
    // Taking it off one is always allowed
    expect(await donationsRepository.setTransfer(open.id, null)).toMatchObject({
      ok: true,
    });
  });

  it("counts a settled gift in the round of the day it was settled", async () => {
    // Given on 20 November, its recipient choosing until 3 December
    const settled = await donationOn(new Date("2026-11-20T10:00:00Z"));
    await sentGift(new Date("2026-12-03T21:59:59.999Z"), {
      donationId: settled.id,
      chosenAt: new Date("2026-12-03T10:00:00Z"),
      chosenBy: "recipient",
    });
    // Given on 5 December, its recipient still to choose
    const open = await donationOn(new Date("2026-12-05T10:00:00Z"));
    await sentGift(new Date("2026-12-20T21:59:59.999Z"), {
      donationId: open.id,
    });
    // Given on 5 December, the donor having chosen
    const donorChose = await donationOn(new Date("2026-12-05T10:00:00Z"));
    await createTestGift({ donationId: donorChose.id, chooser: "donor" });

    const ids = async (dateFrom: string, dateTo: string) =>
      (
        await donationTransfersRepository.previewDateRange({ dateFrom, dateTo })
      ).map(({ id }) => id);
    expect(await ids("2026-11-01", "2026-11-30")).toEqual([]);
    expect(await ids("2026-12-01", "2026-12-31")).toEqual([
      settled.id,
      donorChose.id,
    ]);
    // Listed by the day it was settled, not its payment's: it isn't taken
    // for one of November's and left out
    const [first] = await donationTransfersRepository.previewDateRange({
      dateFrom: "2026-12-01",
      dateTo: "2026-12-31",
    });
    expect(first?.datetime).toEqual(new Date("2026-12-03T10:00:00Z"));
  });
});
