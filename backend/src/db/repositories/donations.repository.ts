import { estonianDay } from "../../utils/estonian-time";
import {
  eq,
  and,
  or,
  gte,
  lt,
  lte,
  asc,
  desc,
  isNotNull,
  isNull,
  sql,
  inArray,
  not,
  type SQL,
} from "drizzle-orm";
import { db, type Database } from "../client";
import {
  donations,
  donationTransfers,
  type Donation,
  type NewDonation,
} from "../schema";
import { awaitingGiftChoice } from "./gifts.repository";
import type {
  ReconcilableDonation,
  MatchSource,
} from "../../utils/reconciliation";

interface FindAllOptions {
  limit?: number;
  offset?: number;
}

interface FindByTransactionParams {
  amount: number;
  dateFrom: string | Date;
  dateTo: string | Date;
  idCode?: string;
}

interface SumParams {
  externalDonation?: boolean;
  excludeOrganizationInternalIds?: string[];
}

interface SumInRangeParams extends SumParams {
  dateFrom: string | Date;
  dateTo: string | Date;
}

export class DonationsRepository {
  constructor(private database: Database = db) {}

  /**
   * Find a donation by ID
   */
  async findById(id: number): Promise<Donation | undefined> {
    return this.database.query.donations.findFirst({
      where: eq(donations.id, id),
    });
  }

  /**
   * Find a donation by ID with all relations
   */
  async findByIdWithRelations(id: number) {
    return this.database.query.donations.findFirst({
      where: eq(donations.id, id),
      with: {
        donor: true,
        organizationDonations: true,
        recurringDonation: true,
        donationTransfer: true,
      },
    });
  }

  /**
   * Find donations by donor ID
   */
  async findByDonorId(donorId: number): Promise<Donation[]> {
    return this.database.query.donations.findMany({
      where: eq(donations.donorId, donorId),
      orderBy: [desc(donations.datetime)],
    });
  }

  /**
   * Find finalized donations
   */
  async findFinalized(): Promise<Donation[]> {
    return this.database.query.donations.findMany({
      where: eq(donations.finalized, true),
      orderBy: [desc(donations.datetime)],
    });
  }

  /**
   * Find unfinalized donations
   */
  async findUnfinalized(): Promise<Donation[]> {
    return this.database.query.donations.findMany({
      where: eq(donations.finalized, false),
      orderBy: [desc(donations.datetime)],
    });
  }

  /**
   * Find all donations (with pagination)
   */
  async findAll(options?: FindAllOptions) {
    return this.database.query.donations.findMany({
      orderBy: [desc(donations.datetime)],
      limit: options?.limit,
      offset: options?.offset,
      with: {
        donor: true,
        organizationDonations: true,
      },
    });
  }

  /**
   * Paginated, sortable, filterable donations list for the admin panel.
   *
   * `dateFrom` and `dateTo` are Estonian days, written "2026-06-30", and both
   * are included whole: a gift at 23:30 on the 30th in Tallinn is on the
   * 30th, one at 00:30 on the 1st isn't, though both are on the 30th in UTC.
   * Same convention as donationTransfersRepository.previewDateRange.
   */
  async findWithFilters(options: {
    page: number;
    pageSize: number;
    sortBy?: string;
    sortDir?: "asc" | "desc";
    finalized?: boolean;
    dateFrom?: string;
    dateTo?: string;
    donorId?: number;
    transferId?: number;
    hasTransfer?: boolean;
    hasCompany?: boolean;
    orgId?: string;
    amountMin?: number;
    amountMax?: number;
    transactionId?: string;
    hasTransactionId?: boolean;
  }) {
    const { page, pageSize, sortBy = "datetime", sortDir = "desc" } = options;

    const conditions = [];
    if (options.finalized !== undefined)
      conditions.push(eq(donations.finalized, options.finalized));
    const from = options.dateFrom ? estonianDay(options.dateFrom) : null;
    if (from) conditions.push(gte(donations.datetime, from[0]));
    const to = options.dateTo ? estonianDay(options.dateTo) : null;
    if (to) conditions.push(lt(donations.datetime, to[1]));
    if (options.donorId !== undefined)
      conditions.push(eq(donations.donorId, options.donorId));
    if (options.transferId !== undefined)
      conditions.push(eq(donations.donationTransferId, options.transferId));
    if (options.hasTransfer === true)
      conditions.push(isNotNull(donations.donationTransferId));
    if (options.hasTransfer === false)
      conditions.push(isNull(donations.donationTransferId));
    if (options.hasCompany === true)
      conditions.push(isNotNull(donations.companyCode));
    if (options.hasCompany === false)
      conditions.push(isNull(donations.companyCode));
    if (options.amountMin !== undefined)
      conditions.push(gte(donations.amount, options.amountMin));
    if (options.amountMax !== undefined)
      conditions.push(lte(donations.amount, options.amountMax));
    if (options.transactionId)
      conditions.push(eq(donations.transactionId, options.transactionId));
    if (options.hasTransactionId === true)
      conditions.push(isNotNull(donations.transactionId));
    if (options.hasTransactionId === false)
      conditions.push(isNull(donations.transactionId));
    if (options.orgId) {
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM organization_donations
          WHERE organization_donations.donation_id = ${donations.id}
          AND organization_donations.organization_internal_id = ${options.orgId}
        )`,
      );
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const sortCol = (() => {
      switch (sortBy) {
        case "id":
          return donations.id;
        case "amount":
          return donations.amount;
        case "finalized":
          return donations.finalized;
        case "paymentMethod":
          return donations.paymentMethod;
        case "companyName":
          return donations.companyName;
        case "transactionId":
          return donations.transactionId;
        default:
          return donations.datetime;
      }
    })();
    const orderByClause = sortDir === "asc" ? asc(sortCol) : desc(sortCol);

    const [data, countResult] = await Promise.all([
      this.database.query.donations.findMany({
        where,
        orderBy: [orderByClause],
        limit: pageSize,
        offset: (page - 1) * pageSize,
        with: { donor: true, organizationDonations: true },
      }),
      // Totals across every matching row, not just this page. The pending
      // (unfinalized) share is split out because, unless the status filter
      // excludes them, abandoned payment attempts would inflate the sum.
      this.database
        .select({
          total: sql<number>`cast(count(*) as int)`,
          totalAmount: sql<number>`cast(coalesce(sum(${donations.amount}), 0) as int)`,
          pendingAmount: sql<number>`cast(coalesce(sum(${donations.amount}) filter (where not ${donations.finalized}), 0) as int)`,
        })
        .from(donations)
        .where(where),
    ]);

    const [totals] = countResult;
    return {
      data,
      total: totals?.total ?? 0,
      totalAmount: totals?.totalAmount ?? 0,
      pendingAmount: totals?.pendingAmount ?? 0,
    };
  }

  /**
   * Find donation by transaction details (for matching bank transactions)
   */
  async findByTransaction(params: FindByTransactionParams) {
    const dateFrom =
      typeof params.dateFrom === "string"
        ? new Date(params.dateFrom)
        : params.dateFrom;
    const dateTo =
      typeof params.dateTo === "string"
        ? new Date(params.dateTo)
        : params.dateTo;

    // Find donations matching amount and date range
    const matchingDonations = await this.database.query.donations.findMany({
      where: and(
        eq(donations.amount, params.amount),
        gte(donations.datetime, dateFrom),
        lte(donations.datetime, dateTo),
      ),
      with: {
        donor: true,
      },
    });

    // If idCode provided, filter by donor's idCode
    if (params.idCode) {
      return matchingDonations.filter((d) => d.donor?.idCode === params.idCode);
    }

    return matchingDonations;
  }

  /**
   * Create a new donation
   */
  async create(
    data: NewDonation & { datetime?: string | Date },
  ): Promise<Donation> {
    const [donation] = await this.database
      .insert(donations)
      .values({
        donorId: data.donorId ?? null,
        amount: data.amount,
        datetime:
          typeof data.datetime === "string"
            ? new Date(data.datetime)
            : (data.datetime ?? new Date()),
        finalized: data.finalized !== undefined ? data.finalized : false,
        paymentMethod: data.paymentMethod || null,
        iban: data.iban || null,
        comment: data.comment || null,
        companyName: data.companyName || null,
        companyCode: data.companyCode || null,
        sentToOrganization:
          data.sentToOrganization !== undefined
            ? data.sentToOrganization
            : false,
        dedicationName: data.dedicationName || null,
        dedicationEmail: data.dedicationEmail || null,
        dedicationMessage: data.dedicationMessage || null,
        externalDonation:
          data.externalDonation !== undefined ? data.externalDonation : false,
        locale: data.locale,
        newsletter: data.newsletter ?? null,
        recurringDonationId: data.recurringDonationId || null,
        donationTransferId: data.donationTransferId || null,
        transactionId: data.transactionId || null,
        transactionMatchSource: data.transactionMatchSource || null,
        processorFeeCents: data.processorFeeCents ?? null,
      })
      .returning();
    if (!donation) throw new Error("Failed to insert donation");
    return donation;
  }

  /**
   * Update a donation
   */
  async update(
    id: number,
    data: Partial<NewDonation>,
  ): Promise<Donation | undefined> {
    const [donation] = await this.database
      .update(donations)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(eq(donations.id, id))
      .returning();
    return donation;
  }

  /**
   * Mark a paid donation finalized, with what the payment says about it.
   * Only one call can: the update matches the donation only while it isn't
   * finalized, so of two notifications for one payment the second gets
   * undefined back and knows the first one handled it.
   */
  async finalize(
    id: number,
    payment: Pick<NewDonation, "iban" | "paymentMethod"> = {},
  ): Promise<Donation | undefined> {
    const [donation] = await this.database
      .update(donations)
      .set({
        ...payment,
        finalized: true,
        paymentStatus: "PAID",
        updatedAt: new Date(),
      })
      .where(and(eq(donations.id, id), eq(donations.finalized, false)))
      .returning();
    return donation;
  }

  /**
   * Records what the payment provider reports about a payment that didn't go
   * through, such as "ABANDONED". A paid donation keeps "PAID": a later
   * report doesn't undo the payment.
   */
  async recordPaymentStatus(id: number, status: string): Promise<void> {
    await this.database
      .update(donations)
      .set({ paymentStatus: status, updatedAt: new Date() })
      .where(and(eq(donations.id, id), eq(donations.finalized, false)));
  }

  /**
   * Finalized donations in the shape the reconciliation engine expects
   * (`src/utils/reconciliation.ts`), with the donor's ID code joined in.
   */
  async findForReconciliation(
    opts: { onlyUnreconciled?: boolean } = {},
  ): Promise<ReconcilableDonation[]> {
    const where = opts.onlyUnreconciled
      ? and(eq(donations.finalized, true), isNull(donations.transactionId))
      : eq(donations.finalized, true);

    const rows = await this.database.query.donations.findMany({
      where,
      orderBy: [asc(donations.id)],
      with: {
        donor: { columns: { idCode: true, firstName: true, lastName: true } },
      },
    });

    return rows.map((d) => ({
      id: d.id,
      amountCents: d.amount,
      datetime: d.datetime.toISOString(),
      companyCode: d.companyCode,
      donorIdCode: d.donor?.idCode ?? null,
      donorName: d.donor
        ? [d.donor.firstName, d.donor.lastName].filter(Boolean).join(" ") ||
          null
        : null,
    }));
  }

  /**
   * The distinct set of bank transaction IDs (archiving codes) already recorded
   * on donations — a code here means "this bank line is accounted for".
   */
  async reconciledTransactionIds(): Promise<Set<string>> {
    const rows = await this.database
      .selectDistinct({ code: donations.transactionId })
      .from(donations)
      .where(isNotNull(donations.transactionId));
    return new Set(
      rows.map((r) => r.code).filter((c): c is string => c !== null),
    );
  }

  /** Which of these bank lines (archiving codes) have a donation linked. */
  async codesWithDonations(codes: string[]): Promise<string[]> {
    if (codes.length === 0) return [];
    const rows = await this.database
      .selectDistinct({ code: donations.transactionId })
      .from(donations)
      .where(inArray(donations.transactionId, codes));
    return rows.flatMap((r) => (r.code ? [r.code] : []));
  }

  /**
   * Record the bank transaction ID (LHV "Arhiveerimistunnus") a donation was
   * reconciled against, and how the match was made. A donation already on
   * another bank line keeps it, as its money came in once, unless `moveFrom`
   * names that line: then someone saw it there, linked to the wrong line, and
   * chose to move it.
   */
  async setTransactionId(
    id: number,
    transactionId: string,
    source: MatchSource,
    moveFrom?: string,
  ): Promise<
    | { ok: true; movedFrom: string | null }
    | { ok: false; reason: "not-found" }
    | { ok: false; reason: "on-another-line"; transactionId: string }
  > {
    const setWhere = (onLine: SQL | undefined) =>
      this.database
        .update(donations)
        .set({
          transactionId,
          transactionMatchSource: source,
          updatedAt: new Date(),
        })
        .where(and(eq(donations.id, id), onLine))
        .returning({ id: donations.id });
    const linked = await setWhere(
      or(
        isNull(donations.transactionId),
        eq(donations.transactionId, transactionId),
      ),
    );
    if (linked.length > 0) return { ok: true, movedFrom: null };
    if (moveFrom) {
      const moved = await setWhere(eq(donations.transactionId, moveFrom));
      if (moved.length > 0) return { ok: true, movedFrom: moveFrom };
    }
    const donation = await this.findById(id);
    return donation?.transactionId
      ? {
          ok: false,
          reason: "on-another-line",
          transactionId: donation.transactionId,
        }
      : { ok: false, reason: "not-found" };
  }

  /**
   * Record a donation's share of a card-payout processor fee (cents).
   */
  async setProcessorFee(id: number, cents: number): Promise<boolean> {
    const updated = await this.database
      .update(donations)
      .set({ processorFeeCents: cents, updatedAt: new Date() })
      .where(eq(donations.id, id))
      .returning({ id: donations.id });
    return updated.length > 0;
  }

  /**
   * Mark donations as sent to organization
   */
  async markAsSentToOrganization(ids: number[]): Promise<Donation[]> {
    if (ids.length === 0) return [];

    return this.database
      .update(donations)
      .set({
        sentToOrganization: true,
        updatedAt: new Date(),
      })
      .where(inArray(donations.id, ids))
      .returning();
  }

  /**
   * Add donations to a transfer batch (unconditional — used by the data-import
   * restore path). The admin flow uses {@link assignToTransfer}, which guards
   * against non-finalized or already-assigned donations.
   */
  async addToTransfer(
    donationIds: number[],
    transferId: number,
  ): Promise<Donation[]> {
    if (donationIds.length === 0) return [];

    return this.database
      .update(donations)
      .set({
        donationTransferId: transferId,
        updatedAt: new Date(),
      })
      .where(inArray(donations.id, donationIds))
      .returning();
  }

  /**
   * Attach donations to a transfer round. Eligibility is the UPDATE's own WHERE
   * clause — a single atomic statement, no check-then-act race: a finalized
   * donation that is unassigned or already on this same round (idempotent) is
   * updated; anything else is left untouched and reported in `conflicting`.
   *
   * The eligible subset IS written even when `conflicting` is non-empty, so the
   * caller must run this inside a transaction and roll back (throw) on a
   * conflict — which is what the transfer service does.
   */
  async assignToTransfer(
    donationIds: number[],
    transferId: number,
  ): Promise<{ ok: boolean; conflicting: number[] }> {
    if (donationIds.length === 0) return { ok: true, conflicting: [] };

    const updated = await this.database
      .update(donations)
      .set({ donationTransferId: transferId, updatedAt: new Date() })
      .where(
        and(
          inArray(donations.id, donationIds),
          eq(donations.finalized, true),
          or(
            isNull(donations.donationTransferId),
            eq(donations.donationTransferId, transferId),
          ),
          not(awaitingGiftChoice(donations.id)),
        ),
      )
      .returning({ id: donations.id });

    const assigned = new Set(updated.map((r) => r.id));
    const conflicting = donationIds.filter((id) => !assigned.has(id));
    return { ok: conflicting.length === 0, conflicting };
  }

  /**
   * Move a single donation onto a transfer round, or off one (`transferId`
   * null). Unlike {@link assignToTransfer} this *reassigns* — a donation that
   * is already on another round is moved. Attaching still requires the donation
   * to be finalized and the target round to exist; detaching is always allowed.
   */
  async setTransfer(
    donationId: number,
    transferId: number | null,
  ): Promise<
    | { ok: true; previousTransferId: number | null }
    | {
        ok: false;
        reason:
          | "not-found"
          | "transfer-not-found"
          | "not-finalized"
          | "awaiting-gift-choice";
      }
  > {
    // One transaction, with the donation row itself locked (`for("update")`)
    // for the whole thing — otherwise the read of its *current* round is a
    // stale snapshot: a concurrent removeFromTransfer/setTransfer on the same
    // donation could commit between our SELECT and our UPDATE, and we'd
    // unconditionally overwrite it with a decision made from data that's no
    // longer true (reviving a donation someone just detached, reporting a
    // stale previousTransferId). Locking the row makes any concurrent writer
    // on it block until we commit, then see *our* result as their "current"
    // — same effect as assignToTransfer's atomic single UPDATE...WHERE, just
    // expressed as a lock because this op's WHERE isn't a fixed value.
    //
    // `for("key share")` on the target round only needs to block a concurrent
    // delete, not a concurrent read, so it stays the lighter lock.
    return this.database.transaction(async (tx) => {
      const [donation] = await tx
        .select({
          id: donations.id,
          finalized: donations.finalized,
          donationTransferId: donations.donationTransferId,
        })
        .from(donations)
        .where(eq(donations.id, donationId))
        .for("update");
      if (!donation)
        return { ok: false as const, reason: "not-found" as const };

      if (transferId !== null) {
        if (!donation.finalized) {
          return { ok: false as const, reason: "not-finalized" as const };
        }
        const [target] = await tx
          .select({ id: donationTransfers.id })
          .from(donationTransfers)
          .where(eq(donationTransfers.id, transferId))
          .for("key share");
        if (!target) {
          return { ok: false as const, reason: "transfer-not-found" as const };
        }
        // A gift's recipient may still choose where it goes, as in
        // assignToTransfer.
        const [awaiting] = await tx
          .select({ id: donations.id })
          .from(donations)
          .where(
            and(eq(donations.id, donationId), awaitingGiftChoice(donations.id)),
          );
        if (awaiting) {
          return {
            ok: false as const,
            reason: "awaiting-gift-choice" as const,
          };
        }
      }

      if (donation.donationTransferId !== transferId) {
        await tx
          .update(donations)
          .set({ donationTransferId: transferId, updatedAt: new Date() })
          .where(eq(donations.id, donationId));
      }
      return {
        ok: true as const,
        previousTransferId: donation.donationTransferId ?? null,
      };
    });
  }

  /**
   * Clear the transfer link on the given donations (undo `addToTransfer`).
   *
   * Pass `fromTransferId` to scope the detach to one round: a donation that has
   * since been moved elsewhere is then left alone. The transfer-detail "Remove"
   * button passes it so a stale page can't pull a donation off a round it was
   * reassigned to.
   */
  async removeFromTransfer(
    donationIds: number[],
    fromTransferId?: number,
  ): Promise<Donation[]> {
    if (donationIds.length === 0) return [];

    return this.database
      .update(donations)
      .set({
        donationTransferId: null,
        updatedAt: new Date(),
      })
      .where(
        fromTransferId === undefined
          ? inArray(donations.id, donationIds)
          : and(
              inArray(donations.id, donationIds),
              eq(donations.donationTransferId, fromTransferId),
            ),
      )
      .returning();
  }

  /**
   * Sum of all finalized donations (excluding external donations and tips)
   * This is used for statistics
   */
  async sumFinalizedDonations(params?: SumParams): Promise<number> {
    // Build the WHERE conditions
    const conditions = [eq(donations.finalized, true)];

    if (params?.externalDonation !== undefined) {
      conditions.push(eq(donations.externalDonation, params.externalDonation));
    }

    // Get all matching donations
    const matchingDonations = await this.database.query.donations.findMany({
      where: and(...conditions),
      with: {
        organizationDonations: true,
      },
    });

    // If we need to exclude specific organizations, sum only the amounts
    // that don't go to those organizations
    const excludeIds = params?.excludeOrganizationInternalIds;
    if (excludeIds && excludeIds.length > 0) {
      let total = 0;
      for (const donation of matchingDonations) {
        const orgDonationsFiltered = donation.organizationDonations.filter(
          (od) => !excludeIds.includes(od.organizationInternalId),
        );
        total += orgDonationsFiltered.reduce((sum, od) => sum + od.amount, 0);
      }
      return total;
    }

    // Otherwise, sum all donation amounts
    return matchingDonations.reduce((sum, d) => sum + d.amount, 0);
  }

  /**
   * Sum of finalized donations within a date range (for campaigns)
   */
  async sumFinalizedDonationsInRange(
    params: SumInRangeParams,
  ): Promise<number> {
    const dateFrom =
      typeof params.dateFrom === "string"
        ? new Date(params.dateFrom)
        : params.dateFrom;
    const dateTo =
      typeof params.dateTo === "string"
        ? new Date(params.dateTo)
        : params.dateTo;

    const conditions = [
      eq(donations.finalized, true),
      gte(donations.datetime, dateFrom),
      lte(donations.datetime, dateTo),
    ];

    if (params.externalDonation !== undefined) {
      conditions.push(eq(donations.externalDonation, params.externalDonation));
    }

    const matchingDonations = await this.database.query.donations.findMany({
      where: and(...conditions),
      with: {
        organizationDonations: true,
      },
    });

    const excludeIdsInRange = params.excludeOrganizationInternalIds;
    if (excludeIdsInRange && excludeIdsInRange.length > 0) {
      let total = 0;
      for (const donation of matchingDonations) {
        const orgDonationsFiltered = donation.organizationDonations.filter(
          (od) => !excludeIdsInRange.includes(od.organizationInternalId),
        );
        total += orgDonationsFiltered.reduce((sum, od) => sum + od.amount, 0);
      }
      return total;
    }

    return matchingDonations.reduce((sum, d) => sum + d.amount, 0);
  }

  /**
   * Count total donations
   */
  async count(): Promise<number> {
    const result = await this.database
      .select({ count: sql`count(*)` })
      .from(donations);
    return Number(result[0].count);
  }

  /**
   * Count finalized donations
   */
  async countFinalized(): Promise<number> {
    const result = await this.database
      .select({ count: sql`count(*)` })
      .from(donations)
      .where(eq(donations.finalized, true));
    return Number(result[0].count);
  }

  /**
   * Delete a donation (and its organization_donations via cascade)
   */
  async delete(id: number): Promise<void> {
    await this.database.delete(donations).where(eq(donations.id, id));
  }

  /**
   * Find donations by date range
   */
  async findByDateRange(dateFrom: string | Date, dateTo: string | Date) {
    const from = typeof dateFrom === "string" ? new Date(dateFrom) : dateFrom;
    const to = typeof dateTo === "string" ? new Date(dateTo) : dateTo;

    return this.database.query.donations.findMany({
      where: and(gte(donations.datetime, from), lte(donations.datetime, to)),
      orderBy: [desc(donations.datetime)],
      with: {
        donor: true,
        organizationDonations: true,
      },
    });
  }

  /**
   * Find donations not yet sent to organizations
   */
  async findNotSentToOrganization() {
    return this.database.query.donations.findMany({
      where: and(
        eq(donations.finalized, true),
        eq(donations.sentToOrganization, false),
      ),
      orderBy: [desc(donations.datetime)],
      with: {
        donor: true,
        organizationDonations: true,
      },
    });
  }
}

export const donationsRepository = new DonationsRepository();
