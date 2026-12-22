import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { strapiAdmin } from "../../../../lib/api";
import { readJson } from "../../../../lib/read-json";
import { fetchOrgNameMap } from "../../../../lib/orgs";
import { formatEuros } from "../../../../lib/money";
import { donationStatus } from "../../../../lib/donation-status";
import { Badge } from "../../../../components/ui/badge";
import { EntityLink } from "../../../../components/entity-link";
import { DonationTransferEditor } from "../_components/donation-transfer-editor";
import {
  bankTransactionHref,
  donorHref,
  organizationHref,
  recurringDonationHref,
} from "../../../../lib/entity-links";
import { formatDate, formatDateTime } from "../../../../lib/dates";
import { paidBy } from "../../../../lib/payment-method";
import { BackLink } from "../../../../components/back-link";

// ── Types ─────────────────────────────────────────────────────────────────────

/** A donation given as a present: who it's for, and how far it's got. */
type GiftDetail = {
  delivery: string;
  recipientName: string;
  senderName: string;
  recipientEmail: string | null;
  recipientPhone: string | null;
  message: string | null;
  /** The paper the email has, a copy the gift keeps */
  wrapper: { id: string } | null;
  locale: string;
  sendAt: string;
  chooser: string;
  sendingAt: string | null;
  sentAt: string | null;
  attempts: number;
  retryAt: string | null;
  failedAt: string | null;
  error: string | null;
  chooseBy: string | null;
  remindedAt: string | null;
  chosenAt: string | null;
  chosenBy: string | null;
  calledAt: string | null;
  notifiedAt: string | null;
  forgottenAt: string | null;
};

type DonationDetail = {
  id: number;
  datetime: string;
  amount: number;
  finalized: boolean;
  paymentMethod: string | null;
  iban: string | null;
  transactionId: string | null;
  transactionMatchSource: string | null;
  processorFeeCents: number | null;
  comment: string | null;
  externalDonation: boolean;
  companyName: string | null;
  companyCode: string | null;
  dedicationName: string | null;
  dedicationEmail: string | null;
  dedicationMessage: string | null;
  donorId: number | null;
  recurringDonationId: number | null;
  donationTransferId: number | null;
  donor: {
    id: number;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    idCode: string | null;
  } | null;
  organizationDonations: {
    organizationInternalId: string;
    amount: number;
  }[];
  recurringDonation: { id: number } | null;
  donationTransfer: {
    id: number;
    datetime: string;
  } | null;
  gift: GiftDetail | null;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function donorName(donor: DonationDetail["donor"]): string | null {
  if (!donor) return null;
  if (donor.firstName && donor.lastName)
    return `${donor.firstName} ${donor.lastName}`;
  return donor.email ?? null;
}

/** Where a gift's email or call has got to. */
function deliveryStatus(gift: GiftDetail, finalized: boolean): string {
  if (gift.delivery === "call" && gift.calledAt) {
    return `Called ${formatDateTime(gift.calledAt)}`;
  }
  if (gift.failedAt) return `Not sent: failed ${formatDateTime(gift.failedAt)}`;
  if (gift.sentAt) return `Sent ${formatDateTime(gift.sentAt)}`;
  // Given up on, its details deleted: unpaid for a week, or a call whose
  // day is long gone
  if (gift.forgottenAt) {
    const not = gift.delivery === "call" ? "Not called" : "Not sent";
    return finalized ? not : `${not}: not paid in time`;
  }
  if (!finalized) return "Waiting for the payment";
  if (gift.delivery === "call") return `To call on ${formatDate(gift.sendAt)}`;
  if (gift.sendingAt) return "Being sent";
  if (gift.retryAt) {
    return `Tried ${gift.attempts}×, again ${formatDateTime(gift.retryAt)}`;
  }
  return `To send ${formatDateTime(gift.sendAt)}`;
}

/** Who chose where a gift goes, or who may still. */
function choiceStatus(gift: GiftDetail): string {
  if (gift.chooser !== "recipient") return "The donor chose";
  if (gift.chosenBy === "recipient" && gift.chosenAt) {
    return `The recipient chose, ${formatDateTime(gift.chosenAt)}`;
  }
  // Nobody chose: it keeps the split it was given with, the default one or
  // the donor's own
  if (gift.chosenBy === "default" && gift.chosenAt) {
    if (gift.failedAt) return "The recipient couldn't choose: the email failed";
    if (!gift.sentAt) return "The recipient couldn't choose: it wasn't sent";
    return `The recipient didn't choose by ${formatDateTime(gift.chooseBy ?? gift.chosenAt)}`;
  }
  if (gift.chooseBy) {
    const reminded = gift.remindedAt
      ? `, reminded ${formatDateTime(gift.remindedAt)}`
      : "";
    return `The recipient can choose until ${formatDateTime(gift.chooseBy)}${reminded}`;
  }
  return "The recipient chooses, once it's sent";
}

// ── Sub-components ────────────────────────────────────────────────────────────

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-lg border bg-card p-5">
      <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
      {children}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

type Params = Promise<{ id: string }>;

// The number, not a name: tab titles end up in the browser's history.
export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `Donation #${id}` };
}

export default async function DonationDetailPage({
  params,
}: {
  params: Params;
}) {
  const { id } = await params;

  const [res, orgNames] = await Promise.all([
    strapiAdmin(`/api/admin-panel/donations/${id}`, { cache: "no-store" }),
    fetchOrgNameMap(),
  ]);

  // a bad or unknown ID is "not found"; anything else is the error page,
  // whose Try again fetches it again
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) throw new Error(`Couldn't load the donation (${res.status})`);

  const { data: donation } = await readJson<{ data: DonationDetail }>(res);

  return (
    <div className="max-w-2xl space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <BackLink href="/donations">Donations</BackLink>
        <h1 className="text-2xl font-bold">Donation #{donation.id}</h1>
      </div>

      {/* Key details */}
      <Section title="Details">
        <Field label="Amount">{formatEuros(donation.amount)}</Field>
        <Field label="Date">{formatDateTime(donation.datetime)}</Field>
        <Field label="Status">
          {(() => {
            const status = donationStatus(
              donation.finalized,
              donation.datetime,
            );
            if (status === "finalized")
              return <Badge variant="default">Finalized</Badge>;
            if (status === "cancelled")
              return (
                <Badge
                  variant="destructive"
                  title="Still pending after 24+ hours — likely an abandoned payment attempt"
                >
                  Cancelled
                </Badge>
              );
            return <Badge variant="secondary">Pending</Badge>;
          })()}
        </Field>
        <Field label="Paid by">
          {paidBy(donation) ?? (
            <span className="text-muted-foreground">Not known</span>
          )}
        </Field>
        {donation.iban && (
          <Field label="IBAN">
            <span className="font-mono text-xs">{donation.iban}</span>
          </Field>
        )}
        <Field label="Transaction ID">
          {donation.transactionId ? (
            <span className="flex flex-wrap gap-x-2 font-mono text-xs">
              <EntityLink href={bankTransactionHref(donation.transactionId)}>
                {donation.transactionId}
              </EntityLink>
              {donation.transactionMatchSource && (
                <span className="text-muted-foreground">
                  ({donation.transactionMatchSource})
                </span>
              )}
            </span>
          ) : (
            <span className="text-muted-foreground">Not reconciled</span>
          )}
        </Field>
        {typeof donation.processorFeeCents === "number" && (
          <Field label="Card fee">
            {formatEuros(donation.processorFeeCents)}
            <span className="ml-2 text-muted-foreground">
              (net {formatEuros(donation.amount - donation.processorFeeCents)})
            </span>
          </Field>
        )}
        {donation.comment && <Field label="Comment">{donation.comment}</Field>}
        {donation.externalDonation && (
          <Field label="External">
            <Badge variant="outline">External</Badge>
          </Field>
        )}
        <Field label="Transfer">
          <DonationTransferEditor
            donationId={donation.id}
            transferId={donation.donationTransferId}
            finalized={donation.finalized}
          />
        </Field>
        {donation.recurringDonation && (
          <Field label="Recurring donation">
            <EntityLink
              href={recurringDonationHref(donation.recurringDonation.id)}
            >
              #{donation.recurringDonation.id}
            </EntityLink>
          </Field>
        )}
      </Section>

      {/* Donor */}
      {donation.donor && (
        <Section title="Donor">
          <Field label="Name">
            {donorName(donation.donor) ? (
              <EntityLink href={donorHref(donation.donor.id)}>
                {donorName(donation.donor)}
              </EntityLink>
            ) : (
              "—"
            )}
          </Field>
          {donation.donor.email && (
            <Field label="Email">{donation.donor.email}</Field>
          )}
          {donation.donor.idCode && (
            <Field label="ID code">
              <span className="font-mono text-xs">{donation.donor.idCode}</span>
            </Field>
          )}
        </Section>
      )}

      {/* Company (conditional) */}
      {(donation.companyName || donation.companyCode) && (
        <Section title="Company">
          {donation.companyName && (
            <Field label="Company name">{donation.companyName}</Field>
          )}
          {donation.companyCode && (
            <Field label="Company code">
              <span className="font-mono text-xs">{donation.companyCode}</span>
            </Field>
          )}
        </Section>
      )}

      {/* Dedication (conditional) */}
      {(donation.dedicationName ||
        donation.dedicationEmail ||
        donation.dedicationMessage) && (
        <Section title="Dedication">
          {donation.dedicationName && (
            <Field label="Name">{donation.dedicationName}</Field>
          )}
          {donation.dedicationEmail && (
            <Field label="Email">{donation.dedicationEmail}</Field>
          )}
          {donation.dedicationMessage && (
            <Field label="Message">{donation.dedicationMessage}</Field>
          )}
        </Section>
      )}

      {/* Gift (conditional) */}
      {donation.gift && (
        <Section title="Gift">
          {donation.gift.forgottenAt ? (
            <Field label="Personal data">
              Names, message and contacts deleted{" "}
              {formatDateTime(donation.gift.forgottenAt)}
            </Field>
          ) : (
            <>
              <Field label="Recipient">{donation.gift.recipientName}</Field>
              <Field label="From">{donation.gift.senderName}</Field>
            </>
          )}
          <Field label="By">
            {donation.gift.delivery === "call" ? "Phone call" : "Email"}
            {donation.gift.locale === "en" ? ", in English" : ", in Estonian"}
          </Field>
          {donation.gift.recipientEmail && (
            <Field label="Email">{donation.gift.recipientEmail}</Field>
          )}
          {donation.gift.recipientPhone && (
            <Field label="Phone">{donation.gift.recipientPhone}</Field>
          )}
          <Field label="Status">
            {deliveryStatus(donation.gift, donation.finalized)}
          </Field>
          {donation.gift.notifiedAt && (
            <Field label="Team told">
              {formatDateTime(donation.gift.notifiedAt)}
            </Field>
          )}
          {donation.gift.failedAt && donation.gift.error && (
            <Field label="Why">
              <span className="font-mono text-xs">{donation.gift.error}</span>
            </Field>
          )}
          <Field label="Where it goes">{choiceStatus(donation.gift)}</Field>
          {donation.gift.message && (
            <Field label="Message">
              <span className="whitespace-pre-line">
                {donation.gift.message}
              </span>
            </Field>
          )}
        </Section>
      )}

      {/* Organization split */}
      {donation.organizationDonations.length > 0 && (
        <Section title="Organization split">
          <div className="space-y-2">
            {donation.organizationDonations.map((od) => (
              <div
                key={od.organizationInternalId}
                className="flex justify-between text-sm"
              >
                <EntityLink href={organizationHref(od.organizationInternalId)}>
                  {orgNames.get(od.organizationInternalId) ??
                    od.organizationInternalId}
                </EntityLink>
                <span className="font-medium tabular-nums">
                  {formatEuros(od.amount)}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
