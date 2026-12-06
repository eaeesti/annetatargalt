/**
 * Test Database Helper
 *
 * Provides utilities for setting up and tearing down test database state.
 * Uses the same Drizzle database as the app (configured via env vars).
 */

import { db } from "../client";
import {
  donors,
  emailCampaigns,
  emailSends,
  donations,
  organizationDonations,
  recurringDonations,
  organizationRecurringDonations,
  donationTransfers,
  bankTransactions,
  bankTransactionFiles,
  senderDonorAliases,
  gifts,
  type Donor,
  type NewDonor,
  type Donation,
  type NewDonation,
  type OrganizationDonation,
  type NewOrganizationDonation,
  type RecurringDonation,
  type NewRecurringDonation,
  type OrganizationRecurringDonation,
  type NewOrganizationRecurringDonation,
  type DonationTransfer,
  type NewDonationTransfer,
  type BankTransaction,
  type NewBankTransaction,
  type Gift,
  type NewGift,
} from "../schema";
import { sql } from "drizzle-orm";
import { giftWrapper } from "../../utils/gift-wrappers";

/**
 * Clean all test data from the database
 * WARNING: This will delete ALL data in the donations database
 */
export async function cleanDatabase(): Promise<void> {
  // Delete in correct order to respect foreign key constraints
  await db.delete(emailSends); // FK → email_campaigns, donors
  await db.delete(emailCampaigns);
  await db.delete(organizationDonations);
  await db.delete(gifts); // FK → donations
  await db.delete(donations); // FK → bank_transactions, donors, ...
  await db.delete(bankTransactionFiles); // FK → bank_transactions
  await db.delete(bankTransactions);
  await db.delete(senderDonorAliases);
  await db.delete(organizationRecurringDonations);
  await db.delete(recurringDonations);
  await db.delete(donationTransfers);
  await db.delete(donors);
}

/**
 * Reset auto-increment sequences (optional, for predictable IDs in tests)
 */
export async function resetSequences(): Promise<void> {
  await db.execute(sql`ALTER SEQUENCE donors_id_seq RESTART WITH 1`);
  await db.execute(sql`ALTER SEQUENCE donations_id_seq RESTART WITH 1`);
  await db.execute(
    sql`ALTER SEQUENCE organization_donations_id_seq RESTART WITH 1`,
  );
  await db.execute(
    sql`ALTER SEQUENCE recurring_donations_id_seq RESTART WITH 1`,
  );
  await db.execute(
    sql`ALTER SEQUENCE organization_recurring_donations_id_seq RESTART WITH 1`,
  );
  await db.execute(
    sql`ALTER SEQUENCE donation_transfers_id_seq RESTART WITH 1`,
  );
}

/**
 * Create a test donor
 */
export async function createTestDonor(
  data: Partial<NewDonor> = {},
): Promise<Donor> {
  const [donor] = await db
    .insert(donors)
    .values({
      idCode: data.idCode || "38207162722",
      firstName: data.firstName || "Test",
      lastName: data.lastName || "Donor",
      email: data.email || "test@example.com",
      ...data,
    })
    .returning();
  if (!donor) throw new Error("Failed to insert test donor");
  return donor;
}

/**
 * Create a test donation
 */
export async function createTestDonation(
  data: Partial<NewDonation> = {},
): Promise<Donation> {
  const [donation] = await db
    .insert(donations)
    .values({
      donorId: data.donorId ?? null,
      amount: data.amount ?? 1000, // 10.00 EUR in cents
      datetime: data.datetime ?? new Date(),
      finalized: data.finalized !== undefined ? data.finalized : true,
      paymentMethod: data.paymentMethod ?? null,
      iban: data.iban ?? null,
      comment: data.comment ?? null,
      companyName: data.companyName ?? null,
      companyCode: data.companyCode ?? null,
      sentToOrganization:
        data.sentToOrganization !== undefined ? data.sentToOrganization : false,
      dedicationName: data.dedicationName ?? null,
      dedicationEmail: data.dedicationEmail ?? null,
      dedicationMessage: data.dedicationMessage ?? null,
      externalDonation:
        data.externalDonation !== undefined ? data.externalDonation : false,
      recurringDonationId: data.recurringDonationId ?? null,
      donationTransferId: data.donationTransferId ?? null,
      transactionId: data.transactionId ?? null,
      processorFeeCents: data.processorFeeCents ?? null,
      locale: data.locale ?? "et",
      newsletter: data.newsletter ?? null,
    })
    .returning();
  if (!donation) throw new Error("Failed to insert test donation");
  return donation;
}

/**
 * Create a test organization donation (junction record)
 */
export async function createTestOrganizationDonation(
  data: NewOrganizationDonation,
): Promise<OrganizationDonation> {
  const [orgDonation] = await db
    .insert(organizationDonations)
    .values({
      donationId: data.donationId,
      organizationInternalId: data.organizationInternalId,
      amount: data.amount,
    })
    .returning();
  if (!orgDonation)
    throw new Error("Failed to insert test organization donation");
  return orgDonation;
}

/**
 * Create a test recurring donation
 */
export async function createTestRecurringDonation(
  data: Partial<NewRecurringDonation> & { donorId: number },
): Promise<RecurringDonation> {
  const [recurringDonation] = await db
    .insert(recurringDonations)
    .values({
      donorId: data.donorId,
      amount: data.amount ?? 1000,
      companyName: data.companyName ?? null,
      companyCode: data.companyCode ?? null,
      comment: data.comment ?? null,
      bank: data.bank ?? null,
      locale: data.locale ?? "et",
      datetime: data.datetime ?? new Date(),
      newsletter: data.newsletter ?? null,
    })
    .returning();
  if (!recurringDonation)
    throw new Error("Failed to insert test recurring donation");
  return recurringDonation;
}

/**
 * Create a test organization recurring donation (junction record)
 */
export async function createTestOrganizationRecurringDonation(
  data: NewOrganizationRecurringDonation,
): Promise<OrganizationRecurringDonation> {
  const [orgRecurringDonation] = await db
    .insert(organizationRecurringDonations)
    .values({
      recurringDonationId: data.recurringDonationId,
      organizationInternalId: data.organizationInternalId,
      amount: data.amount,
    })
    .returning();
  if (!orgRecurringDonation)
    throw new Error("Failed to insert test organization recurring donation");
  return orgRecurringDonation;
}

/**
 * Create a test bank transaction (statement credit line)
 */
export async function createTestBankTransaction(
  data: Partial<NewBankTransaction> & { archivingCode: string },
): Promise<BankTransaction> {
  const [row] = await db
    .insert(bankTransactions)
    .values({
      archivingCode: data.archivingCode,
      date: data.date ?? "2026-01-15",
      amount: data.amount ?? 1000,
      description: data.description ?? null,
      counterpartyName: data.counterpartyName ?? null,
      counterpartyAccount: data.counterpartyAccount ?? null,
      senderCode: data.senderCode ?? null,
      category: data.category ?? "undecided",
      grossAmount: data.grossAmount ?? null,
      feeAmount: data.feeAmount ?? null,
      note: data.note ?? null,
      donationTransferId: data.donationTransferId ?? null,
      importedBy: data.importedBy ?? "test",
    })
    .returning();
  if (!row) throw new Error("Failed to insert test bank transaction");
  return row;
}

/**
 * A gift, for a donation of its own made with it unless `donationId` is
 * given: by email, the recipient choosing, due now.
 */
export async function createTestGift(
  data: Partial<NewGift> = {},
): Promise<Gift> {
  const donationId = data.donationId ?? (await createTestDonation()).id;
  const [gift] = await db
    .insert(gifts)
    .values({
      delivery: "email",
      recipientName: "Mari",
      senderName: "Jaan",
      recipientEmail: "mari@example.com",
      replyTo: "jaan@example.com",
      wrapper: giftWrapper("red-dots"),
      locale: "et",
      sendAt: new Date(),
      chooser: "recipient",
      ...data,
      donationId,
    })
    .returning();
  if (!gift) throw new Error("Failed to insert test gift");
  return gift;
}

/**
 * Create a test donation transfer
 */
export async function createTestDonationTransfer(
  data: Partial<NewDonationTransfer> = {},
): Promise<DonationTransfer> {
  const [transfer] = await db
    .insert(donationTransfers)
    .values({
      datetime: data.datetime ?? new Date().toISOString().split("T")[0],
      recipient: data.recipient ?? "Test Recipient",
      notes: data.notes ?? null,
      deductCardFees: data.deductCardFees ?? false,
    })
    .returning();
  if (!transfer) throw new Error("Failed to insert test donation transfer");
  return transfer;
}
