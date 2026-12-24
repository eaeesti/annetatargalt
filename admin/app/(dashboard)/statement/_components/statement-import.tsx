"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../../../../components/ui/button";
import { Badge } from "../../../../components/ui/badge";
import { Input } from "../../../../components/ui/input";
import { EntityLink } from "../../../../components/entity-link";
import { donationHref, donorHref } from "../../../../lib/entity-links";
import { isoDay } from "../../../../lib/dates";
import { euroInputToCents } from "../../../../lib/money";
import { failureMessage } from "../../../../lib/failure-message";
import { readJson } from "../../../../lib/read-json";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";

// ── Types (mirror backend statement service) ─────────────────────────────────

type BankTxn = {
  date: string;
  amountCents: number;
  archivingCode: string;
  description: string;
  idOrRegCode: string;
  counterpartyName: string;
};

type RecurringImport = {
  archivingCode: string;
  transaction: BankTxn;
  donorId: number;
  templateId: number;
  templateAmountCents: number;
  amountCents: number;
  datetime: string;
  orgDonations: { organizationInternalId: string; amountCents: number }[];
  amountDrifted: boolean;
};

type ReconcileRow = {
  donationId: number;
  archivingCode: string;
  source: string;
  amountCents: number | null;
  datetime: string | null;
  donorName: string | null;
};

type CardPayout = {
  transaction: BankTxn;
  resolvedDonationIds: number[];
  resolved: boolean;
  grossCents: number | null;
  feeCents: number | null;
};

type Preview = {
  counts: {
    creditTransactions: number;
    alreadyReconciled: number;
    ignored: number;
    unrecorded: number;
    undirected: number;
    outgoing: number;
    notImported: number;
  };
  reconcile: ReconcileRow[];
  recurringImports: RecurringImport[];
  cardPayouts: CardPayout[];
  needsDecision: { transaction: BankTxn; reason: string }[];
  notADonation: BankTxn[];
  alreadyIgnored: BankTxn[];
  notImported: { transaction: BankTxn; reason: string }[];
  allCredits: BankTxn[];
  allDebits: BankTxn[];
  donorNames: Record<string, string>;
  orgNames: Record<string, string>;
};

/** A donation typed in for a line, as /api/donations/[id] gives it. */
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

type ApplyResult = {
  created: number;
  reconciled: number;
  ignored: number;
  recorded: number;
  directionsFilled: number;
  payoutFeesDerived: number;
  moved: { donationId: number; from: string; to: string }[];
};

/** A donation typed in for a line, to be moved off the line it's on. */
type Move = { donationId: number; from: string };

// ── Helpers ─────────────────────────────────────────────────────────────────

const eur = (cents: number | null) =>
  typeof cents === "number" ? `€${(cents / 100).toFixed(2)}` : "—";

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold">
        {title} <span className="text-muted-foreground">({count})</span>
      </h2>
      <div className="overflow-x-auto rounded-md border">{children}</div>
    </section>
  );
}

/**
 * The donation typed in for a line, looked up once typing stops, so that a
 * wrong number shows before Apply: its day, amount and donor, and whether
 * it's already another line's. Apply refuses that one unless it's ticked to
 * be moved, for a donation that was linked to the wrong line.
 */
function TypedDonation({
  value,
  code,
  lineCents,
  move,
  onMoveChange,
}: {
  value: string;
  code: string;
  lineCents: number;
  move: Move | undefined;
  onMoveChange: (move: Move | null) => void;
}) {
  const id = Number(value.replace(/[^0-9]/g, ""));
  const valid = Number.isInteger(id) && id > 0;
  const [found, setFound] = useState<{
    id: number;
    donation: DonationSummary | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/donations/${id}`, {
          signal: controller.signal,
        });
        if (res.status === 404) {
          setFound({ id, donation: null, error: `No donation #${id}` });
          return;
        }
        if (!res.ok) {
          throw new Error(await failureMessage(res, "Couldn't look it up"));
        }
        setFound({
          id,
          donation: await readJson<DonationSummary>(res),
          error: null,
        });
      } catch (e) {
        if (controller.signal.aborted) return;
        setFound({
          id,
          donation: null,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id, valid]);

  if (!valid) return null;
  if (found?.id !== id) {
    return (
      <span className="mt-1 block text-xs text-muted-foreground">
        Looking up…
      </span>
    );
  }
  const donation = found.donation;
  if (!donation) {
    return (
      <span className="mt-1 block text-xs text-destructive">{found.error}</span>
    );
  }
  const otherLine =
    donation.transactionId && donation.transactionId !== code
      ? donation.transactionId
      : null;
  return (
    <span className="mt-1 block text-xs text-muted-foreground">
      {isoDay(donation.datetime)} ·{" "}
      <span
        className={donation.amount !== lineCents ? "text-amber-600" : undefined}
        title={
          donation.amount !== lineCents
            ? `The line is ${eur(lineCents)}`
            : undefined
        }
      >
        {eur(donation.amount)}
      </span>{" "}
      ·{" "}
      {donation.donorId ? (
        <EntityLink href={donorHref(donation.donorId)} newTab>
          {donation.donorName ?? `#${donation.donorId}`}
        </EntityLink>
      ) : (
        "no donor"
      )}
      {donation.recurringDonationId && (
        <> · standing order #{donation.recurringDonationId}</>
      )}
      {!donation.finalized && <> · unpaid</>}
      {otherLine && (
        <>
          <span className="block text-destructive">
            Already on line {otherLine}
          </span>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={
                move?.donationId === donation.id && move.from === otherLine
              }
              onChange={(e) =>
                onMoveChange(
                  e.target.checked
                    ? { donationId: donation.id, from: otherLine }
                    : null,
                )
              }
            />
            Move it here from line {otherLine}
          </label>
        </>
      )}
    </span>
  );
}

// ── Component ───────────────────────────────────────────────────────────────

export function StatementImport() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<ApplyResult | null>(null);

  // selections
  const [importSel, setImportSel] = useState<Set<string>>(new Set());
  const [reconcileSel, setReconcileSel] = useState<Set<number>>(new Set());
  const [ignoreSel, setIgnoreSel] = useState<Set<string>>(new Set());
  const [payoutIds, setPayoutIds] = useState<Record<string, string>>({});
  // card-payout code → manually entered fee in euros (only when Montonio didn't resolve)
  const [payoutFees, setPayoutFees] = useState<Record<string, string>>({});
  // needs-a-decision, per archivingCode: assign to an existing donation id,
  // or create a donation from a donor's recurring template
  const [manualAssign, setManualAssign] = useState<Record<string, string>>({});
  const [manualDonor, setManualDonor] = useState<Record<string, string>>({});
  // per archivingCode: the donation typed in for it, ticked to be moved here
  // from the line it's on
  const [moves, setMoves] = useState<Record<string, Move>>({});
  // archivingCodes whose sender→donor mapping should be persisted
  const [rememberSel, setRememberSel] = useState<Set<string>>(new Set());

  async function analyse() {
    if (!file) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/statement/preview", {
        method: "POST",
        body: form,
      });
      if (!res.ok) throw new Error(await failureMessage(res, "Failed"));
      const p = await readJson<Preview>(res);
      setPreview(p);
      setImportSel(new Set(p.recurringImports.map((i) => i.archivingCode)));
      setReconcileSel(new Set(p.reconcile.map((r) => r.donationId)));
      setIgnoreSel(new Set(p.notADonation.map((t) => t.archivingCode)));
      setManualAssign({});
      setManualDonor({});
      setMoves({});
      setRememberSel(new Set());
      setPayoutFees({});
      setPayoutIds(
        Object.fromEntries(
          p.cardPayouts
            .filter((c) => c.resolvedDonationIds.length > 0)
            .map((c) => [
              c.transaction.archivingCode,
              c.resolvedDonationIds.join(", "),
            ]),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  const cardPayoutAssignments = useMemo(() => {
    const out: { donationId: number; archivingCode: string }[] = [];
    for (const [code, raw] of Object.entries(payoutIds)) {
      for (const part of raw.split(/[^0-9]+/).filter(Boolean)) {
        const id = Number(part);
        if (Number.isInteger(id) && id > 0)
          out.push({ donationId: id, archivingCode: code });
      }
    }
    return out;
  }, [payoutIds]);

  const manualAssignments = useMemo(() => {
    const out: {
      donationId: number;
      archivingCode: string;
      source: string;
      moveFrom?: string;
    }[] = [];
    for (const [code, raw] of Object.entries(manualAssign)) {
      const id = Number(raw.replace(/[^0-9]/g, ""));
      if (!Number.isInteger(id) || id <= 0) continue;
      // a tick for a donation typed in before this one doesn't move this one
      const move = moves[code];
      out.push({
        donationId: id,
        archivingCode: code,
        source: "manual",
        ...(move?.donationId === id && { moveFrom: move.from }),
      });
    }
    return out;
  }, [manualAssign, moves]);

  const manualRecurring = useMemo(() => {
    const out: { transaction: BankTxn; donorId: number }[] = [];
    if (!preview) return out;
    const byCode = new Map(
      preview.needsDecision.map((n) => [
        n.transaction.archivingCode,
        n.transaction,
      ]),
    );
    for (const [code, raw] of Object.entries(manualDonor)) {
      const donorId = Number(raw.replace(/[^0-9]/g, ""));
      const txn = byCode.get(code);
      if (txn && Number.isInteger(donorId) && donorId > 0)
        out.push({ transaction: txn, donorId });
    }
    return out;
  }, [manualDonor, preview]);

  const rememberSenders = useMemo(
    () =>
      manualRecurring
        .filter(
          (mr) =>
            rememberSel.has(mr.transaction.archivingCode) &&
            mr.transaction.idOrRegCode,
        )
        .map((mr) => ({
          senderCode: mr.transaction.idOrRegCode,
          donorId: mr.donorId,
          note: mr.transaction.counterpartyName,
        })),
    [manualRecurring, rememberSel],
  );

  const selectionChanges =
    importSel.size +
    reconcileSel.size +
    ignoreSel.size +
    cardPayoutAssignments.length +
    manualAssignments.length +
    manualRecurring.length;
  // bank_transactions rows that would be written even with nothing selected
  const rowsToRecord = preview?.counts.unrecorded ?? 0;
  // recorded rows from before lines kept whether money came in or went out
  const rowsToUpdate = preview?.counts.undirected ?? 0;
  const totalChanges = selectionChanges + rowsToRecord + rowsToUpdate;

  async function apply() {
    if (!preview) return;
    setLoading(true);
    setError(null);
    try {
      const payload = {
        reconcile: [
          ...preview.reconcile
            .filter((r) => reconcileSel.has(r.donationId))
            .map((r) => ({
              donationId: r.donationId,
              archivingCode: r.archivingCode,
              source: r.source,
            })),
          ...manualAssignments,
        ],
        recurringImports: preview.recurringImports.filter((i) =>
          importSel.has(i.archivingCode),
        ),
        manualRecurring,
        rememberSenders,
        cardPayoutAssignments,
        cardPayouts: preview.cardPayouts.map((c) => {
          const code = c.transaction.archivingCode;
          // a resolved payout whose fee couldn't be derived still needs manual entry
          const feeCents =
            c.feeCents ?? euroInputToCents(payoutFees[code] ?? "");
          return {
            archivingCode: code,
            grossCents: c.grossCents,
            feeCents,
          };
        }),
        ignore: [
          ...preview.notADonation,
          ...preview.needsDecision.map((n) => n.transaction),
        ]
          .filter((t) => ignoreSel.has(t.archivingCode))
          .map((t) => ({
            archivingCode: t.archivingCode,
            reason: t.description,
          })),
        allCredits: preview.allCredits,
        allDebits: preview.allDebits,
      };
      const res = await fetch("/api/statement/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(await failureMessage(res, "Failed"));
      setResult(await readJson<ApplyResult>(res));
      setPreview(null);
      setFile(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  function toggle<T>(set: Set<T>, setter: (s: Set<T>) => void, key: T) {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setter(next);
  }

  return (
    <div className="space-y-6">
      {/* Upload */}
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="file"
          accept=".csv,text/csv"
          className="max-w-xs"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setPreview(null);
            setResult(null);
          }}
        />
        <Button onClick={analyse} disabled={!file || loading}>
          {loading && !preview ? "Analysing…" : "Analyse"}
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {result && (
        <div className="rounded-md border border-green-600/30 bg-green-600/5 p-4 text-sm">
          Applied: <strong>{result.created}</strong> donations created,{" "}
          <strong>{result.reconciled}</strong> reconciled
          {result.moved.length > 0 && (
            <> ({result.moved.length} moved from another line)</>
          )}
          , <strong>{result.ignored}</strong> ignored,{" "}
          <strong>{result.recorded}</strong> bank rows recorded
          {result.directionsFilled > 0 && (
            <>
              , <strong>{result.directionsFilled}</strong> earlier bank row
              {result.directionsFilled === 1 ? "" : "s"} marked as money in or
              out
            </>
          )}
          {result.payoutFeesDerived > 0 && (
            <>
              , and the fees of <strong>{result.payoutFeesDerived}</strong>{" "}
              Montonio payouts worked out from their donations
            </>
          )}
          .
        </div>
      )}

      {preview && (
        <>
          <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
            <span>{preview.counts.creditTransactions} credit lines</span>
            <span>{preview.counts.alreadyReconciled} already done</span>
            <span>{preview.counts.ignored} previously ignored</span>
            {preview.counts.unrecorded > 0 && (
              <span className="text-foreground">
                {preview.counts.unrecorded} new bank row
                {preview.counts.unrecorded === 1 ? "" : "s"} will be recorded
              </span>
            )}
            {rowsToUpdate > 0 && (
              <span className="text-foreground">
                {rowsToUpdate} earlier bank row{rowsToUpdate === 1 ? "" : "s"}{" "}
                will be marked as money in or out
              </span>
            )}
            {preview.counts.outgoing > 0 && (
              <span>{preview.counts.outgoing} outgoing (debit) lines</span>
            )}
            {preview.counts.notImported > 0 && (
              <span>{preview.counts.notImported} not imported</span>
            )}
          </div>

          <Section
            title="Recurring payments → create donation"
            count={preview.recurringImports.length}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Date</TableHead>
                  <TableHead>Donor</TableHead>
                  <TableHead>Paid</TableHead>
                  <TableHead>Split</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.recurringImports.map((i) => (
                  <TableRow key={i.archivingCode}>
                    <TableCell>
                      <input
                        type="checkbox"
                        checked={importSel.has(i.archivingCode)}
                        onChange={() =>
                          toggle(importSel, setImportSel, i.archivingCode)
                        }
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {i.transaction.date}
                    </TableCell>
                    <TableCell>
                      <EntityLink href={donorHref(i.donorId)} newTab>
                        {preview.donorNames[i.donorId] ??
                          i.transaction.counterpartyName}
                      </EntityLink>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {eur(i.amountCents)}
                      {i.amountDrifted && (
                        <Badge variant="secondary" className="ml-2">
                          template {eur(i.templateAmountCents)}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {i.orgDonations
                        .map(
                          (o) =>
                            `${preview.orgNames[o.organizationInternalId] ?? o.organizationInternalId}: ${eur(o.amountCents)}`,
                        )
                        .join(", ")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          <Section
            title="Bank transfers → assign transaction ID"
            count={preview.reconcile.length}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Donation</TableHead>
                  <TableHead>Donor</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Match</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.reconcile.map((r) => (
                  <TableRow key={r.donationId}>
                    <TableCell>
                      <input
                        type="checkbox"
                        checked={reconcileSel.has(r.donationId)}
                        onChange={() =>
                          toggle(reconcileSel, setReconcileSel, r.donationId)
                        }
                      />
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      <EntityLink href={donationHref(r.donationId)} newTab>
                        #{r.donationId}
                      </EntityLink>
                    </TableCell>
                    <TableCell>{r.donorName ?? "—"}</TableCell>
                    <TableCell>{eur(r.amountCents)}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{r.source}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          <Section title="Montonio payouts" count={preview.cardPayouts.length}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Net</TableHead>
                  <TableHead>Fee</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Donation IDs it covers</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.cardPayouts.map((c) => (
                  <TableRow key={c.transaction.archivingCode}>
                    <TableCell className="whitespace-nowrap">
                      {c.transaction.date}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {eur(c.transaction.amountCents)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {typeof c.feeCents === "number" ? (
                        <span className="text-sm">{eur(c.feeCents)}</span>
                      ) : (
                        <Input
                          className="w-24"
                          placeholder="fee €"
                          value={payoutFees[c.transaction.archivingCode] ?? ""}
                          onChange={(e) =>
                            setPayoutFees((m) => ({
                              ...m,
                              [c.transaction.archivingCode]: e.target.value,
                            }))
                          }
                        />
                      )}
                    </TableCell>
                    <TableCell
                      className="max-w-xs truncate text-xs"
                      title={c.transaction.description}
                    >
                      {c.resolved && (
                        <Badge variant="secondary" className="mr-1">
                          Montonio
                        </Badge>
                      )}
                      {c.transaction.description}
                    </TableCell>
                    <TableCell>
                      <Input
                        placeholder="e.g. 1648, 1649"
                        value={payoutIds[c.transaction.archivingCode] ?? ""}
                        onChange={(e) =>
                          setPayoutIds((m) => ({
                            ...m,
                            [c.transaction.archivingCode]: e.target.value,
                          }))
                        }
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          <Section
            title="Needs a decision"
            count={preview.needsDecision.length}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Sender</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Why</TableHead>
                  <TableHead className="w-32">→ donation #</TableHead>
                  <TableHead className="w-40">→ create for donor #</TableHead>
                  <TableHead className="w-16">Ignore</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.needsDecision.map((n) => {
                  const code = n.transaction.archivingCode;
                  const resolved =
                    ignoreSel.has(code) ||
                    !!manualAssign[code]?.trim() ||
                    !!manualDonor[code]?.trim();
                  return (
                    <TableRow key={code}>
                      <TableCell className="whitespace-nowrap">
                        {n.transaction.date}
                      </TableCell>
                      <TableCell>
                        {n.transaction.counterpartyName}
                        <span
                          className="block max-w-xs truncate text-xs text-muted-foreground"
                          title={n.transaction.description}
                        >
                          {n.transaction.description}
                        </span>
                      </TableCell>
                      <TableCell>{eur(n.transaction.amountCents)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {n.reason}
                      </TableCell>
                      <TableCell>
                        <Input
                          placeholder="#"
                          value={manualAssign[code] ?? ""}
                          disabled={
                            ignoreSel.has(code) || !!manualDonor[code]?.trim()
                          }
                          onChange={(e) =>
                            setManualAssign((m) => ({
                              ...m,
                              [code]: e.target.value,
                            }))
                          }
                        />
                        <TypedDonation
                          value={manualAssign[code] ?? ""}
                          code={code}
                          lineCents={n.transaction.amountCents}
                          move={moves[code]}
                          onMoveChange={(move) =>
                            setMoves((m) => {
                              const { [code]: _, ...rest } = m;
                              return move ? { ...rest, [code]: move } : rest;
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          placeholder="donor #"
                          value={manualDonor[code] ?? ""}
                          disabled={
                            ignoreSel.has(code) || !!manualAssign[code]?.trim()
                          }
                          onChange={(e) =>
                            setManualDonor((m) => ({
                              ...m,
                              [code]: e.target.value,
                            }))
                          }
                        />
                        {!!manualDonor[code]?.trim() &&
                          !!n.transaction.idOrRegCode && (
                            <label className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                              <input
                                type="checkbox"
                                checked={rememberSel.has(code)}
                                onChange={() =>
                                  toggle(rememberSel, setRememberSel, code)
                                }
                              />
                              remember {n.transaction.idOrRegCode}
                            </label>
                          )}
                      </TableCell>
                      <TableCell>
                        <input
                          type="checkbox"
                          checked={ignoreSel.has(code)}
                          onChange={() => toggle(ignoreSel, setIgnoreSel, code)}
                        />
                        {!resolved && (
                          <span
                            className="ml-1 text-xs text-amber-600"
                            title="unresolved — will not be touched"
                          >
                            •
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Section>

          <Section
            title="Not a donation → ignore"
            count={preview.notADonation.length}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Date</TableHead>
                  <TableHead>Sender</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Description</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.notADonation.map((t) => (
                  <TableRow key={t.archivingCode}>
                    <TableCell>
                      <input
                        type="checkbox"
                        checked={ignoreSel.has(t.archivingCode)}
                        onChange={() =>
                          toggle(ignoreSel, setIgnoreSel, t.archivingCode)
                        }
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {t.date}
                    </TableCell>
                    <TableCell>{t.counterpartyName}</TableCell>
                    <TableCell>{eur(t.amountCents)}</TableCell>
                    <TableCell
                      className="max-w-xs truncate text-xs"
                      title={t.description}
                    >
                      {t.description}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>

          {preview.alreadyIgnored.length > 0 && (
            <details className="rounded-md border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
                Previously ignored — skipped{" "}
                <span className="text-muted-foreground">
                  ({preview.alreadyIgnored.length})
                </span>
              </summary>
              <div className="border-t px-3 pt-1 pb-2">
                <p className="py-2 text-xs text-muted-foreground">
                  Already marked <code>ignored</code> in an earlier import. Left
                  untouched — un-ignore one from the Transactions page if
                  needed.
                </p>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Sender</TableHead>
                        <TableHead>Amount</TableHead>
                        <TableHead>Description</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {preview.alreadyIgnored.map((t) => (
                        <TableRow key={t.archivingCode}>
                          <TableCell className="whitespace-nowrap">
                            {t.date}
                          </TableCell>
                          <TableCell>{t.counterpartyName || "—"}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {eur(t.amountCents)}
                          </TableCell>
                          <TableCell
                            className="max-w-xs truncate text-xs"
                            title={t.description}
                          >
                            {t.description}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </details>
          )}

          {preview.notImported.length > 0 && (
            <details className="rounded-md border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
                Not imported{" "}
                <span className="text-muted-foreground">
                  ({preview.notImported.length})
                </span>
              </summary>
              <div className="border-t px-3 pt-1 pb-2">
                <p className="py-2 text-xs text-muted-foreground">
                  Lines the importer can&apos;t place — bank interest and other
                  codeless entries. Never written to the database.
                </p>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Sender</TableHead>
                        <TableHead>Amount</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead>Why</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {preview.notImported.map((n) => (
                        <TableRow
                          key={`${n.transaction.date}-${n.transaction.description}-${n.transaction.amountCents}`}
                        >
                          <TableCell className="whitespace-nowrap">
                            {n.transaction.date}
                          </TableCell>
                          <TableCell>
                            {n.transaction.counterpartyName || "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {eur(n.transaction.amountCents)}
                          </TableCell>
                          <TableCell
                            className="max-w-xs truncate text-xs"
                            title={n.transaction.description}
                          >
                            {n.transaction.description}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {n.reason}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </details>
          )}

          <div className="sticky bottom-0 flex items-center gap-3 border-t bg-background/95 py-3">
            <Button onClick={apply} disabled={loading || totalChanges === 0}>
              {loading
                ? "Applying…"
                : selectionChanges === 0 && rowsToRecord > 0
                  ? `Record ${rowsToRecord} bank row${rowsToRecord === 1 ? "" : "s"}`
                  : selectionChanges === 0 && rowsToUpdate > 0
                    ? `Update ${rowsToUpdate} bank row${rowsToUpdate === 1 ? "" : "s"}`
                    : `Apply ${selectionChanges} change${selectionChanges === 1 ? "" : "s"}`}
            </Button>
            <span className="text-xs text-muted-foreground">
              {importSel.size + manualRecurring.length} create ·{" "}
              {reconcileSel.size + manualAssignments.length} reconcile ·{" "}
              {cardPayoutAssignments.length} card · {ignoreSel.size} ignore
              {rowsToRecord > 0 && <> · {rowsToRecord} bank rows</>}
              {rowsToUpdate > 0 && <> · {rowsToUpdate} updated</>}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
