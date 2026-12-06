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
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import { db, type Database } from "../client";
import {
  donations,
  gifts,
  organizationDonations,
  type Gift,
  type NewGift,
} from "../schema";
import { DAY_MS } from "../../utils/gift";

/** How many times an email is tried before it's failed. */
export const MAX_ATTEMPTS = 5;

/**
 * How long an email waits to be tried again after its first try, second
 * and so on: a mail server that's down for a while doesn't use them all up.
 */
const RETRY_AFTER_MS = [
  60 * 1000,
  15 * 60 * 1000,
  60 * 60 * 1000,
  4 * 60 * 60 * 1000,
];

/**
 * How long a process can be sending an email before it's taken to have
 * stopped: far longer than the mail server is given.
 */
export const STALE_CLAIM_MS = 15 * 60 * 1000;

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

/**
 * A time for a statement of our own: the UTC the columns hold, written out.
 * A Date itself would go to Postgres in the server's own time zone, which a
 * column without one would take as it is: Tallinn's time, hours off.
 */
const utc = (time: Date) => sql`${time.toISOString()}::timestamp`;

/** The ids a statement's RETURNING id gave. */
function ids(result: { rows: { id: number }[] }): number[] {
  return result.rows.map((row) => Number(row.id));
}

/**
 * Take one gift, as the statement's subquery picks it and locks it, skipping
 * those other processes have locked. Compared with = and not IN: a subquery
 * after = runs once, where one after IN may run again and pick another.
 */
function takeOne(set: SQL, where: SQL, orderBy: SQL) {
  return sql`UPDATE gifts SET ${set} WHERE id = (
    SELECT g.id FROM gifts g JOIN donations d ON d.id = g.donation_id
    WHERE ${where} ORDER BY ${orderBy} LIMIT 1
    FOR UPDATE OF g SKIP LOCKED
  ) RETURNING id`;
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

  /** The gift takeOne took, if any. */
  private async taken(statement: SQL): Promise<Gift | undefined> {
    const [id] = ids(await this.database.execute<{ id: number }>(statement));
    return id === undefined ? undefined : this.findById(id);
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
    return this.taken(
      takeOne(
        sql`sending_at = ${utc(now)}, updated_at = ${utc(now)}`,
        sql`g.delivery = 'email' AND d.finalized = true
          AND g.sending_at IS NULL AND g.sent_at IS NULL
          AND g.failed_at IS NULL AND g.forgotten_at IS NULL
          AND g.send_at <= ${utc(now)}
          AND (g.retry_at IS NULL OR g.retry_at <= ${utc(now)})
          ${giftId === undefined ? sql`` : sql`AND g.id = ${giftId}`}`,
        sql`g.send_at`,
      ),
    );
  }

  /**
   * An email sent, or one that may have been. The addresses are kept only
   * while the recipient may still be reminded to choose: `chooseBy` is when
   * their time runs out.
   */
  async markSent(id: number, now: Date, chooseBy: Date | null): Promise<void> {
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
      .where(eq(gifts.id, id));
  }

  /**
   * An email that didn't go out this time, and why: back for a later go,
   * after a wait that grows with each, or failed after MAX_ATTEMPTS. True
   * when it's failed for good.
   */
  async putBack(id: number, now: Date, error: string): Promise<boolean> {
    const [gift] = await this.database
      .select({ attempts: gifts.attempts })
      .from(gifts)
      .where(eq(gifts.id, id));
    if (!gift) return false;
    const attempts = gift.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await this.markFailed(id, now, error);
      return true;
    }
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
      .where(eq(gifts.id, id));
    return false;
  }

  /**
   * An email that won't go out, and why. Its addresses aren't needed any
   * more, and a recipient who never got it can't choose: the gift keeps the
   * split it has, as if their time had run out, and isn't held back from
   * the charities.
   */
  async markFailed(id: number, now: Date, error: string): Promise<void> {
    await this.database.execute(sql`
      UPDATE gifts SET failed_at = ${utc(now)}, error = ${error.slice(0, 1000)},
        attempts = attempts + 1, recipient_email = NULL, reply_to = NULL,
        updated_at = ${utc(now)},
        chosen_by = CASE WHEN chooser = 'recipient' AND chosen_at IS NULL
          THEN 'default' ELSE chosen_by END,
        chosen_at = CASE WHEN chooser = 'recipient' AND chosen_at IS NULL
          THEN ${utc(now)} ELSE chosen_at END
      WHERE id = ${id}
    `);
  }

  /**
   * Put back the emails and reminders taken by a process that stopped
   * before it said how they went, to be sent again: one may have gone out,
   * but twice is better than never. Returns how many.
   */
  async releaseStale(now: Date): Promise<number> {
    const before = new Date(now.getTime() - STALE_CLAIM_MS);
    const emails = await this.database
      .update(gifts)
      .set({ sendingAt: null, updatedAt: now })
      .where(
        and(
          lt(gifts.sendingAt, before),
          isNull(gifts.sentAt),
          isNull(gifts.failedAt),
        ),
      )
      .returning({ id: gifts.id });
    // A reminder that went, or never will, has its address forgotten
    const reminders = await this.database
      .update(gifts)
      .set({ remindedAt: null, updatedAt: now })
      .where(and(lt(gifts.remindedAt, before), isNotNull(gifts.recipientEmail)))
      .returning({ id: gifts.id });
    return emails.length + reminders.length;
  }

  /**
   * Take a recipient to remind, once: theirs to choose, not chosen, at
   * least a day after the email, and their time running out within
   * `remindBeforeMs`. One at a time, as claimDue. See forgetAddress and
   * unclaimReminder for after.
   */
  async claimReminder(
    now: Date,
    remindBeforeMs: number,
  ): Promise<Gift | undefined> {
    const until = new Date(now.getTime() + remindBeforeMs);
    const sentBefore = new Date(now.getTime() - DAY_MS);
    return this.taken(
      takeOne(
        sql`reminded_at = ${utc(now)}, updated_at = ${utc(now)}`,
        sql`g.chooser = 'recipient' AND g.chosen_at IS NULL
          AND g.reminded_at IS NULL AND g.recipient_email IS NOT NULL
          AND (g.retry_at IS NULL OR g.retry_at <= ${utc(now)})
          AND g.sent_at <= ${utc(sentBefore)}
          AND g.choose_by > ${utc(now)} AND g.choose_by <= ${utc(until)}`,
        sql`g.choose_by`,
      ),
    );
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
    return this.taken(
      takeOne(
        sql`chosen_at = ${utc(now)}, chosen_by = 'default',
          recipient_email = NULL, reply_to = NULL, retry_at = NULL,
          updated_at = ${utc(now)}`,
        sql`g.chooser = 'recipient' AND g.chosen_at IS NULL
          AND g.choose_by <= ${utc(now)}`,
        sql`g.choose_by`,
      ),
    );
  }

  /**
   * Delete what's personal in the gifts whose donation is still unpaid
   * `afterMs` after it was made, the names and message too: a payment that
   * hasn't come by then won't, and one that does is a donation like any
   * other, its gift given up on, and where it goes settled as it is.
   */
  async forgetUnpaid(now: Date, afterMs: number): Promise<void> {
    const before = new Date(now.getTime() - afterMs);
    await this.database.execute(sql`
      UPDATE gifts g SET recipient_email = NULL, recipient_phone = NULL,
        reply_to = NULL, recipient_name = '', sender_name = '', message = NULL,
        forgotten_at = ${utc(now)}, updated_at = ${utc(now)},
        chosen_by = CASE WHEN g.chooser = 'recipient' AND g.chosen_at IS NULL
          THEN 'default' ELSE g.chosen_by END,
        chosen_at = CASE WHEN g.chooser = 'recipient' AND g.chosen_at IS NULL
          THEN ${utc(now)} ELSE g.chosen_at END
      FROM donations d
      WHERE d.id = g.donation_id AND d.finalized = false
        AND g.created_at < ${utc(before)} AND g.forgotten_at IS NULL
    `);
  }

  /**
   * Delete what's personal in the gifts done with at least `afterMs` ago:
   * where it goes settled, or, when the donor chose, its email sent or
   * failed; a call made, or one never made, from its day. Its names and
   * message go, so its page goes with them.
   */
  async forgetDone(now: Date, afterMs: number): Promise<number> {
    const before = new Date(now.getTime() - afterMs);
    const result = await this.database.execute<{ id: number }>(sql`
      UPDATE gifts SET recipient_name = '', sender_name = '', message = NULL,
        recipient_email = NULL, recipient_phone = NULL, reply_to = NULL,
        forgotten_at = ${utc(now)}, updated_at = ${utc(now)}
      WHERE forgotten_at IS NULL AND (
        (delivery = 'email' AND chooser = 'recipient'
          AND chosen_at < ${utc(before)})
        OR (delivery = 'email' AND chooser = 'donor'
          AND coalesce(sent_at, failed_at) < ${utc(before)})
        OR (delivery = 'call'
          AND coalesce(called_at, send_at) < ${utc(before)})
      )
      RETURNING id
    `);
    return ids(result).length;
  }

  /**
   * Tell the team of the calls whose day has come, each once: paid for, not
   * made, and not told of yet. `tell` tells them how many, and says whether
   * it did. The calls stay locked while it does, so that another process
   * doesn't tell them too, and one that stops before it's done leaves them
   * to be told of on a later go.
   */
  async tellOfCalls(
    now: Date,
    tell: (count: number) => Promise<boolean>,
  ): Promise<void> {
    await this.database.transaction(async (tx) => {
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
        )
        .for("update", { of: gifts, skipLocked: true });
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
