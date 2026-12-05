import type { Core } from "@strapi/strapi";
import type { Context } from "koa";
import { donationsRepository } from "../../../../db/repositories/donations.repository";
import { giftsRepository } from "../../../../db/repositories/gifts.repository";
import { auditLog } from "../utils/audit-log";
import { dayOf, idOf, isRecord } from "../../../../utils/narrow";
import { EXPORT_ROW_LIMIT, isExport } from "../utils/export";

const VALID_PAGE_SIZES = [25, 50, 100, 250];
const VALID_SORT_COLS = new Set([
  "id",
  "datetime",
  "amount",
  "finalized",
  "paymentMethod",
  "companyName",
  "transactionId",
]);

export default ({ strapi: _strapi }: { strapi: Core.Strapi }) => ({
  async list(ctx: Context) {
    const q = ctx.request.query;
    const exporting = isExport(q);

    const page = exporting ? 1 : Math.max(1, Number(q.page ?? 1));
    const pageSizeRaw = Number(q.pageSize ?? 50);
    const pageSize = exporting
      ? EXPORT_ROW_LIMIT
      : VALID_PAGE_SIZES.includes(pageSizeRaw)
        ? pageSizeRaw
        : 50;

    const sortByRaw = String(q.sortBy ?? "datetime");
    const sortBy = VALID_SORT_COLS.has(sortByRaw) ? sortByRaw : "datetime";
    const sortDir = q.sortDir === "asc" ? ("asc" as const) : ("desc" as const);

    const finalized =
      q.finalized !== undefined ? String(q.finalized) === "true" : undefined;
    // Estonian days, written "2026-06-30"; anything else isn't a filter.
    const dateFrom = dayOf(q.dateFrom);
    const dateTo = dayOf(q.dateTo);
    const donorId = q.donorId ? Number(q.donorId) : undefined;
    const transferId = q.transferId ? Number(q.transferId) : undefined;
    const hasTransfer =
      q.hasTransfer !== undefined
        ? String(q.hasTransfer) === "true"
        : undefined;
    const hasCompany =
      q.hasCompany !== undefined ? String(q.hasCompany) === "true" : undefined;
    const orgId = q.orgId ? String(q.orgId) : undefined;
    const transactionId = q.transactionId ? String(q.transactionId) : undefined;
    const hasTransactionId =
      q.hasTransactionId !== undefined
        ? String(q.hasTransactionId) === "true"
        : undefined;
    // UI sends euros; DB stores cents
    const amountMin = q.amountMin
      ? Math.round(Number(q.amountMin) * 100)
      : undefined;
    const amountMax = q.amountMax
      ? Math.round(Number(q.amountMax) * 100)
      : undefined;

    const { data, total, totalAmount, pendingAmount } =
      await donationsRepository.findWithFilters({
        page,
        pageSize,
        sortBy,
        sortDir,
        finalized,
        dateFrom,
        dateTo,
        donorId,
        transferId,
        hasTransfer,
        hasCompany,
        orgId,
        amountMin,
        amountMax,
        transactionId,
        hasTransactionId,
      });

    await auditLog(
      ctx,
      exporting ? "donations.export" : "donations.list",
      exporting ? `${data.length} rows` : undefined,
    );

    return ctx.send({
      data,
      pagination: {
        page,
        pageSize,
        total,
        pageCount: Math.ceil(total / pageSize),
      },
      totals: { amount: totalAmount, pendingAmount },
    });
  },

  async findOne(ctx: Context) {
    const id = idOf(ctx.params.id);
    if (!id) {
      return ctx.badRequest("Invalid donation ID");
    }

    const donation = await donationsRepository.findByIdWithRelations(id);
    if (!donation) {
      return ctx.notFound("Donation not found");
    }

    await auditLog(ctx, "donations.findOne", String(id));

    // A gift's, if it's one: who it's for, and how far it's got
    const gift = await giftsRepository.findByDonationId(id);
    return ctx.send({ data: { ...donation, gift: gift ?? null } });
  },

  // Move a donation between transfer rounds (or clear its round). The only
  // mutable field on this endpoint today.
  async update(ctx: Context) {
    const id = idOf(ctx.params.id);
    if (!id) return ctx.badRequest("Invalid donation ID");

    const body = isRecord(ctx.request.body) ? ctx.request.body : {};
    if (!("donationTransferId" in body)) {
      return ctx.badRequest("Nothing to update");
    }

    const raw = body.donationTransferId;
    let transferId: number | null;
    if (raw === null) {
      transferId = null;
    } else if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) {
      transferId = raw;
    } else {
      return ctx.badRequest(
        "donationTransferId must be a positive integer or null",
      );
    }

    const result = await donationsRepository.setTransfer(id, transferId);
    if (!result.ok) {
      if (result.reason === "not-found") {
        return ctx.notFound("Donation not found");
      }
      if (result.reason === "transfer-not-found") {
        return ctx.badRequest(`Transfer #${transferId} does not exist`);
      }
      if (result.reason === "awaiting-gift-choice") {
        return ctx.badRequest(
          "This gift's recipient can still choose where it goes",
        );
      }
      return ctx.badRequest(
        "Only finalized donations can be added to a transfer round",
      );
    }

    await auditLog(
      ctx,
      "donations.update",
      // lead with the bare id so an id-scoped audit lookup still finds it
      `${id} transfer ${result.previousTransferId ?? "—"} → ${transferId ?? "—"}`,
    );
    return ctx.send({ ok: true });
  },
});
