import { NextResponse, type NextRequest } from "next/server";
import { relay, strapiAdmin } from "../../../../lib/api";
import { readJson } from "../../../../lib/read-json";

type Params = { params: Promise<{ id: string }> };

/** What the statement import shows of a donation typed in for a line. */
type DonationSummary = {
  id: number;
  datetime: string;
  amount: number;
  finalized: boolean;
  transactionId: string | null;
  recurringDonationId: number | null;
  donorId: number | null;
  donorName: string | null;
};

type DonationDetail = Omit<DonationSummary, "donorName"> & {
  donor: { firstName: string | null; lastName: string | null } | null;
};

// Only what the import needs goes to the browser, not the donor's email,
// ID code or IBAN, which the detail has.
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const res = await strapiAdmin(
    `/api/admin-panel/donations/${encodeURIComponent(id)}`,
    { cache: "no-store" },
  );
  if (!res.ok) return relay(res);
  const { data } = await readJson<{ data: DonationDetail }>(res);
  const summary: DonationSummary = {
    id: data.id,
    datetime: data.datetime,
    amount: data.amount,
    finalized: data.finalized,
    transactionId: data.transactionId,
    recurringDonationId: data.recurringDonationId,
    donorId: data.donorId,
    donorName:
      [data.donor?.firstName, data.donor?.lastName].filter(Boolean).join(" ") ||
      null,
  };
  return NextResponse.json(summary);
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  return relay(
    await strapiAdmin(`/api/admin-panel/donations/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: await request.text(),
    }),
  );
}
