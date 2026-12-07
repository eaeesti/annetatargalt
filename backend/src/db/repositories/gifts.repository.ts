import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import { db, type Database, type Transaction } from "../client";
import {
  donations,
  gifts,
  organizationDonations,
  type Gift,
  type NewGift,
} from "../schema";
import type { GiftWrapper } from "../../utils/gift-wrappers";
import { estonianDate, estonianMidnight } from "../../utils/estonian-time";

/**
 * How long an email waits to be tried again after its first try, its
 * second, and every one after that.
 */
const RETRY_AFTER_MS = [60 * 1000, 15 * 60 * 1000, 60 * 60 * 1000];

/**
 * How many times an email is tried before it's failed: the quick tries,
 * then every hour for three days, so that a mail server down for a day,
 * as on Christmas morning, fails none of the gifts due meanwhile.
 */
export const MAX_ATTEMPTS = RETRY_AFTER_MS.length + 3 * 24;

/**
 * How long a process can be sending an email before it's taken to have
 * stopped: far longer than the mail server is given.
 */
export const STALE_CLAIM_MS = 15 * 60 * 1000;

/** What's personal in a gift, deleted: see forgetUnpaid and forgetDone. */
const FORGOTTEN = {
  recipientName: "",
  senderName: "",
  message: null,
  recipientEmail: null,
  recipientPhone: null,
  replyTo: null,
};

/**
 * Whether a donation is a gift whose recipient hasn't chosen where it goes
 * yet: until then, it isn't put on a transfer.
 */
export function awaitingGiftChoice(donationId: SQLWrapper) {
  return exists(
    db
      .select({ id: gifts.id })
      .from(gifts)
      .where(
        and(
          eq(gifts.donationId, donationId),
          eq(gifts.chooser, "recipient"),
          isNull(gifts.chosenAt),
        ),
      ),
  );
}

/** A gift's email as a process took it to send it (claimDue). */
export type TakenGift = Pick<Gift, "id" | "sendingAt">;

/**
 * The gift as this process took it, not let go and taken by another since
 * (releaseStale), nor sent or failed by another meanwhile: how its email
 * went is still this process's to say.
 */
function stillTaken(gift: TakenGift) {
  return and(
    eq(gifts.id, gift.id),
    gift.sendingAt
      ? eq(gifts.sendingAt, gift.sendingAt)
      : isNull(gifts.sendingAt),
    isNull(gifts.sentAt),
    isNull(gifts.failedAt),
  );
}

/**
 * Settles the gifts `which` picks whose recipient was to choose and hasn't:
 * they keep the split they have, as if their time had run out.
 */
async function settleUnchosen(
  database: Database | Transaction,
  which: SQL | undefined,
  now: Date,
) {
  await database
    .update(gifts)
    .set({ chosenAt: now, chosenBy: "default" })
    .where(and(which, eq(gifts.chooser, "recipient"), isNull(gifts.chosenAt)));
}

export class GiftsRepository {
  constructor(private database: Database = db) {}

  async create(data: NewGift): Promise<Gift> {
    const [gift] = await this.database.insert(gifts).values(data).returning();
    if (!gift) throw new Error("The gift wasn't saved");
    return gift;
  }

  async findById(id: number): Promise<Gift | undefined> {
    return this.database.query.gifts.findFirst({ where: eq(gifts.id, id) });
  }

  async findByDonationId(donationId: number): Promise<Gift | undefined> {
    return this.database.query.gifts.findFirst({
      where: eq(gifts.donationId, donationId),
    });
  }

  /**
   * The ribbons' colours ("#rrggbb") of the papers gifts have, each once:
   * one taken out of utils/gift-wrappers since may have a colour no paper
   * there has.
   */
  async findWrappers(): Promise<GiftWrapper[]> {
    const rows = await this.database
      .selectDistinct({ wrapper: gifts.wrapper })
      .from(gifts)
      .where(isNotNull(gifts.wrapper));
    return rows.flatMap(({ wrapper }) => (wrapper ? [wrapper] : []));
  }

  async findRibbons(): Promise<string[]> {
    const rows = await this.database
      .selectDistinct({
        ribbon: sql<string | null>`${gifts.wrapper} ->> 'ribbon'`,
      })
      .from(gifts)
      .where(isNotNull(gifts.wrapper));
    return rows.flatMap(({ ribbon }) => (ribbon ? [ribbon] : []));
  }

  /**
   * Take the gift `next` picks, locking it and passing over those another
   * process has locked, with `changes`. Compared with = and not IN: a
   * subquery after = runs once, where one after IN may run again and pick
   * another.
   */
  private async take(
    next: SQLWrapper,
    changes: Partial<NewGift>,
  ): Promise<Gift | undefined> {
    const [taken] = await this.database
      .update(gifts)
      .set(changes)
      .where(eq(gifts.id, next))
      .returning();
    return taken;
  }

  /**
   * Take an email that's due, to send it: paid for, its time come, not
   * waiting to be tried again, and not taken yet; or only if it's the one
   * `giftId`. One at a time, so a process that's told to stop has none
   * taken and not sent. Two processes never take the same one.
   */
  async claimDue(
    now: Date,
    { giftId }: { giftId?: number } = {},
  ): Promise<Gift | undefined> {
    const next = this.database
      .select({ id: gifts.id })
      .from(gifts)
      .innerJoin(donations, eq(donations.id, gifts.donationId))
      .where(
        and(
          eq(gifts.delivery, "email"),
          eq(donations.finalized, true),
          isNull(gifts.sendingAt),
          isNull(gifts.sentAt),
          isNull(gifts.failedAt),
          isNull(gifts.forgottenAt),
          lte(gifts.sendAt, now),
          or(isNull(gifts.retryAt), lte(gifts.retryAt, now)),
          giftId === undefined ? undefined : eq(gifts.id, giftId),
        ),
      )
      .orderBy(asc(gifts.sendAt))
      .limit(1)
      .for("update", { of: gifts, skipLocked: true });
    return this.take(next, { sendingAt: now, updatedAt: now });
  }

  /**
   * An email sent. The addresses are kept only while the recipient may still
   * be reminded to choose: `chooseBy` is when their time runs out.
   */
  async markSent(
    gift: TakenGift,
    now: Date,
    chooseBy: Date | null,
  ): Promise<void> {
    await this.database
      .update(gifts)
      .set({
        sentAt: now,
        chooseBy,
        retryAt: null,
        error: null,
        updatedAt: now,
        ...(chooseBy ? {} : { recipientEmail: null, replyTo: null }),
      })
      .where(stillTaken(gift));
  }

  /**
   * An email that didn't go out this time, and why: back for a later go,
   * after a wait that grows with each, or failed after MAX_ATTEMPTS. True
   * when it's failed for good.
   */
  async putBack(gift: TakenGift, now: Date, error: string): Promise<boolean> {
    const [taken] = await this.database
      .select({ attempts: gifts.attempts })
      .from(gifts)
      .where(stillTaken(gift));
    if (!taken) return false;
    const attempts = taken.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) return this.markFailed(gift, now, error);
    const wait = RETRY_AFTER_MS[Math.min(attempts, RETRY_AFTER_MS.length) - 1];
    await this.database
      .update(gifts)
      .set({
        sendingAt: null,
        attempts,
        retryAt: new Date(now.getTime() + (wait ?? 0)),
        error: error.slice(0, 1000),
        updatedAt: now,
      })
      .where(stillTaken(gift));
    return false;
  }

  /**
   * An email that won't go out, and why: false, and nothing changes, when
   * another process has taken it since. Its addresses aren't needed any
   * more, and a recipient who never got it can't choose: the gift keeps the
   * split it has, as if their time had run out, and isn't held back from
   * the charities.
   */
  async markFailed(
    gift: TakenGift,
    now: Date,
    error: string,
  ): Promise<boolean> {
    return this.database.transaction(async (tx) => {
      const [failed] = await tx
        .update(gifts)
        .set({
          failedAt: now,
          error: error.slice(0, 1000),
          attempts: sql`${gifts.attempts} + 1`,
          recipientEmail: null,
          replyTo: null,
          updatedAt: now,
        })
        .where(stillTaken(gift))
        .returning({ id: gifts.id });
      if (!failed) return false;
      await settleUnchosen(tx, eq(gifts.id, gift.id), now);
      return true;
    });
  }

  /**
   * The emails taken by a process that stopped before it said how they
   * went, as it took them: each is a try that failed, to be put back
   * (putBack). One may have gone out, but twice is better than never, and
   * one that stops every process that sends it is failed in the end.
   */
  async findStaleEmails(now: Date): Promise<Gift[]> {
    return this.database.query.gifts.findMany({
      where: and(
        lt(gifts.sendingAt, new Date(now.getTime() - STALE_CLAIM_MS)),
        isNull(gifts.sentAt),
        isNull(gifts.failedAt),
      ),
    });
  }

  /**
   * Put back the reminders taken by a process that stopped before it said
   * how they went, to be sent again: they're taken only while there's
   * time to choose. Returns how many.
   */
  async releaseStaleReminders(now: Date): Promise<number> {
    const before = new Date(now.getTime() - STALE_CLAIM_MS);
    // A reminder that went, or never will, has its address forgotten
    const reminders = await this.database
      .update(gifts)
      .set({ remindedAt: null, updatedAt: now })
      .where(and(lt(gifts.remindedAt, before), isNotNull(gifts.recipientEmail)))
      .returning({ id: gifts.id });
    return reminders.length;
  }

  /**
   * Take a recipient to remind, once: theirs to choose, not chosen, their
   * email from an earlier day, and their time running out within
   * `remindBeforeMs`. One at a time, as claimDue. See forgetAddress and
   * unclaimReminder for after.
   */
  async claimReminder(
    now: Date,
    remindBeforeMs: number,
  ): Promise<Gift | undefined> {
    const { year, month, day } = estonianDate(now);
    const next = this.database
      .select({ id: gifts.id })
      .from(gifts)
      .where(
        and(
          eq(gifts.chooser, "recipient"),
          isNull(gifts.chosenAt),
          isNull(gifts.remindedAt),
          isNotNull(gifts.recipientEmail),
          or(isNull(gifts.retryAt), lte(gifts.retryAt, now)),
          // Not on the day it came, in Estonia, rather than a day after:
          // one sent in the evening, with a day to choose, would have no
          // daytime left for its reminder
          lt(gifts.sentAt, estonianMidnight(year, month, day)),
          gt(gifts.chooseBy, now),
          lte(gifts.chooseBy, new Date(now.getTime() + remindBeforeMs)),
        ),
      )
      .orderBy(asc(gifts.chooseBy))
      .limit(1)
      .for("update", { skipLocked: true });
    return this.take(next, { remindedAt: now, updatedAt: now });
  }

  /** A reminder that didn't go out this time, to be taken again from `retryAt`. */
  async unclaimReminder(id: number, retryAt: Date): Promise<void> {
    await this.database
      .update(gifts)
      .set({ remindedAt: null, retryAt })
      .where(eq(gifts.id, id));
  }

  /**
   * A recipient who's been reminded is sent nothing more: their address,
   * and the donor's for their replies, aren't needed any more.
   */
  async forgetAddress(id: number, now: Date): Promise<void> {
    await this.database
      .update(gifts)
      .set({
        recipientEmail: null,
        replyTo: null,
        retryAt: null,
        updatedAt: now,
      })
      .where(eq(gifts.id, id));
  }

  /**
   * Settle a gift whose recipient's time ran out: it keeps the split it
   * has, the default one or the donor's own, and its address isn't needed
   * any more. One at a time, as claimDue.
   */
  async settleExpired(now: Date): Promise<Gift | undefined> {
    const next = this.database
      .select({ id: gifts.id })
      .from(gifts)
      .where(
        and(
          eq(gifts.chooser, "recipient"),
          isNull(gifts.chosenAt),
          lte(gifts.chooseBy, now),
        ),
      )
      .orderBy(asc(gifts.chooseBy))
      .limit(1)
      .for("update", { skipLocked: true });
    return this.take(next, {
      chosenAt: now,
      chosenBy: "default",
      recipientEmail: null,
      replyTo: null,
      retryAt: null,
      updatedAt: now,
    });
  }

  /**
   * Delete what's personal in the gifts whose donation is still unpaid
   * `afterMs` after it was made, the names and message too: a payment that
   * hasn't come by then won't, and one that does is a donation like any
   * other, its gift given up on, and where it goes settled as it is.
   *
   * The donations are locked meanwhile: a payment that comes now waits, and
   * finds its gift given up on (GiftService.afterPaid), or was in first, and
   * its gift isn't one of these.
   */
  async forgetUnpaid(now: Date, afterMs: number): Promise<void> {
    await this.database.transaction(async (tx) => {
      const unpaid = await tx
        .select({ id: gifts.id })
        .from(gifts)
        .innerJoin(donations, eq(donations.id, gifts.donationId))
        .where(
          and(
            eq(donations.finalized, false),
            isNull(gifts.forgottenAt),
            lt(gifts.createdAt, new Date(now.getTime() - afterMs)),
          ),
        )
        .for("update");
      if (unpaid.length === 0) return;
      const these = inArray(
        gifts.id,
        unpaid.map(({ id }) => id),
      );
      await settleUnchosen(tx, these, now);
      await tx
        .update(gifts)
        .set({ ...FORGOTTEN, forgottenAt: now, updatedAt: now })
        .where(these);
    });
  }

  /**
   * Delete what's personal in the gifts done with at least `afterMs` ago:
   * where it goes settled, or, when the donor chose, its email sent or
   * failed; a call made, or one never made, from its day. Its names and
   * message go, so its page goes with them.
   */
  async forgetDone(now: Date, afterMs: number): Promise<number> {
    const before = new Date(now.getTime() - afterMs);
    const forgotten = await this.database
      .update(gifts)
      .set({ ...FORGOTTEN, forgottenAt: now, updatedAt: now })
      .where(
        and(
          isNull(gifts.forgottenAt),
          or(
            and(
              eq(gifts.delivery, "email"),
              eq(gifts.chooser, "recipient"),
              lt(gifts.chosenAt, before),
            ),
            and(
              eq(gifts.delivery, "email"),
              eq(gifts.chooser, "donor"),
              or(
                lt(gifts.sentAt, before),
                and(isNull(gifts.sentAt), lt(gifts.failedAt, before)),
              ),
            ),
            and(
              eq(gifts.delivery, "call"),
              or(
                lt(gifts.calledAt, before),
                and(isNull(gifts.calledAt), lt(gifts.sendAt, before)),
              ),
            ),
          ),
        ),
      )
      .returning({ id: gifts.id });
    return forgotten.length;
  }

  /**
   * Tell the team of the calls whose day has come, each once: paid for, not
   * made, and not told of yet. `tell` tells them how many, and says whether
   * it did. One process tells at a time, and one that stops before it's
   * done leaves the calls to be told of on a later go. The calls themselves
   * aren't locked meanwhile, so the team can mark one made.
   */
  async tellOfCalls(
    now: Date,
    tell: (count: number) => Promise<boolean>,
  ): Promise<void> {
    await this.database.transaction(async (tx) => {
      const {
        rows: [lock],
      } = await tx.execute<{ taken: boolean }>(
        sql`SELECT pg_try_advisory_xact_lock(hashtext('gift call notices')) AS taken`,
      );
      if (!lock?.taken) return;
      const due = await tx
        .select({ id: gifts.id })
        .from(gifts)
        .innerJoin(donations, eq(donations.id, gifts.donationId))
        .where(
          and(
            eq(donations.finalized, true),
            eq(gifts.delivery, "call"),
            isNull(gifts.calledAt),
            isNull(gifts.notifiedAt),
            isNull(gifts.forgottenAt),
            lte(gifts.sendAt, now),
          ),
        );
      if (due.length === 0 || !(await tell(due.length))) return;
      await tx
        .update(gifts)
        .set({ notifiedAt: now, updatedAt: now })
        .where(
          inArray(
            gifts.id,
            due.map(({ id }) => id),
          ),
        );
    });
  }

  /**
   * The recipient's choice, in place of the default split: false, and
   * nothing changes, when it isn't theirs to make (any more), or the
   * donation is on a transfer already.
   */
  async choose(
    id: number,
    now: Date,
    amounts: { organizationInternalId: string; amount: number }[],
  ): Promise<boolean> {
    return this.database.transaction(async (tx) => {
      // Both rows locked first, so that nothing changes before both are
      // known to allow it.
      const [gift] = await tx
        .select({ donationId: gifts.donationId })
        .from(gifts)
        .where(
          and(
            eq(gifts.id, id),
            eq(gifts.chooser, "recipient"),
            isNull(gifts.chosenAt),
            gt(gifts.chooseBy, now),
          ),
        )
        .for("update");
      if (!gift) return false;
      const [donation] = await tx
        .select({ transferId: donations.donationTransferId })
        .from(donations)
        .where(eq(donations.id, gift.donationId))
        .for("update");
      if (!donation || donation.transferId !== null) return false;

      await tx
        .update(gifts)
        .set({
          chosenAt: now,
          chosenBy: "recipient",
          recipientEmail: null,
          replyTo: null,
          updatedAt: now,
        })
        .where(eq(gifts.id, id));
      await tx
        .delete(organizationDonations)
        .where(eq(organizationDonations.donationId, gift.donationId));
      await tx.insert(organizationDonations).values(
        amounts.map(({ organizationInternalId, amount }) => ({
          donationId: gift.donationId,
          organizationInternalId,
          amount,
        })),
      );
      return true;
    });
  }

  /**
   * The calls to make, by day: paid for, and not marked made yet. With the
   * donation's split and who gave it, to tell the recipient.
   */
  async findCallsToMake() {
    return this.database.query.gifts.findMany({
      where: and(
        eq(gifts.delivery, "call"),
        isNull(gifts.calledAt),
        isNull(gifts.forgottenAt),
        exists(
          this.database
            .select({ id: donations.id })
            .from(donations)
            .where(
              and(
                eq(donations.id, gifts.donationId),
                eq(donations.finalized, true),
              ),
            ),
        ),
      ),
      orderBy: [asc(gifts.sendAt), asc(gifts.id)],
      with: {
        donation: {
          columns: { id: true, amount: true, datetime: true },
          with: {
            donor: {
              columns: { id: true, firstName: true, lastName: true },
            },
            organizationDonations: {
              columns: { organizationInternalId: true, amount: true },
            },
          },
        },
      },
    });
  }

  /** A call made: its number isn't needed any more. False if it was already. */
  async markCalled(id: number, now: Date): Promise<boolean> {
    const [called] = await this.database
      .update(gifts)
      .set({ calledAt: now, recipientPhone: null, updatedAt: now })
      .where(
        and(
          eq(gifts.id, id),
          eq(gifts.delivery, "call"),
          isNull(gifts.calledAt),
        ),
      )
      .returning({ id: gifts.id });
    return Boolean(called);
  }
}

export const giftsRepository = new GiftsRepository();
