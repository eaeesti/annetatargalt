"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import {
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  ColumnPicker,
  tableColumns,
} from "../../../../components/column-picker";
import { ExportCsvButton } from "../../../../components/export-csv-button";
import { SortIcon } from "../../../../components/sort-icon";
import { useSavedColumnVisibility } from "../../../../hooks/use-saved-column-visibility";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import { donationStatus } from "../../../../lib/donation-status";
import { EntityLink } from "../../../../components/entity-link";
import {
  donationHref,
  donorHref,
  organizationHref,
  transferHref,
} from "../../../../lib/entity-links";
import {
  FilterBuilder,
  type FilterDef,
} from "../../../../components/filter-builder";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import { formatDateTime } from "../../../../lib/dates";
import { LinkedTableRow } from "../../../../components/linked-row";
import { useRememberListUrl } from "../../../../components/remembered-link";
import { ariaSort } from "../../../../lib/aria-sort";
import { paidBy } from "../../../../lib/payment-method";

// ── Types ────────────────────────────────────────────────────────────────────

export type DonationRow = {
  id: number;
  datetime: string;
  amount: number;
  finalized: boolean;
  paymentMethod: string | null;
  recurringDonationId: number | null;
  companyName: string | null;
  companyCode: string | null;
  transactionId: string | null;
  transactionMatchSource: string | null;
  donationTransferId: number | null;
  donor: {
    id: number;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
  } | null;
  organizationDonations: {
    organizationInternalId: string;
    amount: number;
  }[];
};

export type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};

/** Sums across every donation matching the filters, in cents. */
export type Totals = {
  amount: number;
  pendingAmount: number;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatAmount(cents: number): string {
  return `€${(cents / 100).toFixed(2)}`;
}

function donorLabel(row: DonationRow): string | null {
  if (row.companyName) return row.companyName;
  if (row.donor?.firstName && row.donor?.lastName)
    return `${row.donor.firstName} ${row.donor.lastName}`;
  return row.donor?.email ?? null;
}

// ── Component ─────────────────────────────────────────────────────────────────

interface DonationsTableProps {
  data: DonationRow[];
  pagination: Pagination;
  totals: Totals | undefined;
  orgNames: Record<string, string>;
  sortBy: string;
  sortDir: "asc" | "desc";
}

const PAGE_SIZES = [25, 50, 100, 250] as const;

const DEFAULT_COLUMNS: VisibilityState = {
  organizations: false,
  companyName: false,
  companyCode: false,
  transactionId: false,
  donationTransfer: false,
};

// A phone shows when, how much, who and whether it went through.
const PHONE_HIDDEN: VisibilityState = { id: false, paymentMethod: false };

export function DonationsTable({
  data,
  pagination,
  totals,
  orgNames,
  sortBy,
  sortDir,
}: DonationsTableProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  useRememberListUrl("/donations");

  const {
    columnVisibility,
    onColumnVisibilityChange,
    setColumnVisible,
    resetColumnVisibility,
    isDefault,
  } = useSavedColumnVisibility("donations", DEFAULT_COLUMNS, PHONE_HIDDEN);

  function pushUrl(updates: Record<string, string | undefined>) {
    const sp = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined) sp.delete(key);
      else sp.set(key, value);
    }
    router.push(`/donations?${sp.toString()}`);
  }

  function handleSort(col: string) {
    if (sortBy === col) {
      pushUrl({ sortDir: sortDir === "asc" ? "desc" : "asc", page: "1" });
    } else {
      pushUrl({ sortBy: col, sortDir: "desc", page: "1" });
    }
  }

  function SortableHeader({
    col,
    children,
  }: {
    col: string;
    children: React.ReactNode;
  }) {
    return (
      <button
        className="flex items-center font-medium hover:text-foreground"
        onClick={() => handleSort(col)}
      >
        {children}
        <SortIcon col={col} sortBy={sortBy} sortDir={sortDir} />
      </button>
    );
  }

  const sorting: SortingState = [{ id: sortBy, desc: sortDir === "desc" }];

  const columns = useMemo<ColumnDef<DonationRow>[]>(
    () => [
      {
        id: "id",
        accessorKey: "id",
        enableSorting: true,
        header: () => <SortableHeader col="id">ID</SortableHeader>,
        cell: ({ row }) => (
          <EntityLink
            href={donationHref(row.original.id)}
            className="font-mono text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            #{row.original.id}
          </EntityLink>
        ),
      },
      {
        id: "datetime",
        accessorKey: "datetime",
        enableSorting: true,
        header: () => <SortableHeader col="datetime">Date</SortableHeader>,
        cell: ({ row }) => (
          <span className="text-sm whitespace-nowrap">
            {formatDateTime(row.original.datetime)}
          </span>
        ),
      },
      {
        id: "amount",
        accessorKey: "amount",
        enableSorting: true,
        header: () => <SortableHeader col="amount">Amount</SortableHeader>,
        cell: ({ row }) => (
          <span className="font-medium">
            {formatAmount(row.original.amount)}
          </span>
        ),
      },
      {
        id: "donor",
        enableSorting: false,
        header: "Donor",
        cell: ({ row }) => {
          const label = donorLabel(row.original);
          if (!label) return <span className="text-muted-foreground">—</span>;
          const donorId = row.original.donor?.id;
          return donorId ? (
            <EntityLink
              href={donorHref(donorId)}
              stopRowClick
              className="text-sm hover:underline"
            >
              {label}
            </EntityLink>
          ) : (
            <span className="text-sm">{label}</span>
          );
        },
      },
      {
        id: "organizations",
        enableSorting: false,
        header: "Organizations",
        cell: ({ row }) => {
          const ods = row.original.organizationDonations;
          if (ods.length === 0)
            return <span className="text-muted-foreground">—</span>;
          return (
            <span className="text-sm">
              {ods.map((od, i) => (
                <span key={od.organizationInternalId}>
                  {i > 0 && ", "}
                  <EntityLink
                    href={organizationHref(od.organizationInternalId)}
                    stopRowClick
                    className="hover:underline"
                  >
                    {orgNames[od.organizationInternalId] ??
                      od.organizationInternalId}
                  </EntityLink>{" "}
                  ({formatAmount(od.amount)})
                </span>
              ))}
            </span>
          );
        },
      },
      {
        id: "finalized",
        accessorKey: "finalized",
        enableSorting: true,
        header: () => <SortableHeader col="finalized">Status</SortableHeader>,
        cell: ({ row }) => {
          const status = donationStatus(
            row.original.finalized,
            row.original.datetime,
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
        },
      },
      {
        id: "paymentMethod",
        accessorKey: "paymentMethod",
        enableSorting: true,
        header: () => (
          <SortableHeader col="paymentMethod">Paid by</SortableHeader>
        ),
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {paidBy(row.original) ?? "—"}
          </span>
        ),
      },
      {
        id: "companyName",
        accessorKey: "companyName",
        enableSorting: true,
        header: () => (
          <SortableHeader col="companyName">Company</SortableHeader>
        ),
        cell: ({ row }) => (
          <span className="text-sm">{row.original.companyName ?? "—"}</span>
        ),
      },
      {
        id: "companyCode",
        accessorKey: "companyCode",
        enableSorting: false,
        header: "Company Code",
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {row.original.companyCode ?? "—"}
          </span>
        ),
      },
      {
        id: "transactionId",
        accessorKey: "transactionId",
        enableSorting: true,
        header: () => (
          <SortableHeader col="transactionId">Transaction ID</SortableHeader>
        ),
        cell: ({ row }) =>
          row.original.transactionId ? (
            <span
              className="font-mono text-xs"
              title={row.original.transactionMatchSource ?? undefined}
            >
              {row.original.transactionId}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        id: "donationTransfer",
        enableSorting: false,
        header: "Transfer",
        cell: ({ row }) =>
          row.original.donationTransferId ? (
            <EntityLink
              href={transferHref(row.original.donationTransferId)}
              stopRowClick
              className="text-sm hover:underline"
            >
              #{row.original.donationTransferId}
            </EntityLink>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
    ],
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [orgNames, sortBy, sortDir],
  );

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    pageCount: pagination.pageCount,
    state: { sorting, columnVisibility },
    onColumnVisibilityChange,
  });

  const columnLabels: Record<string, string> = {
    id: "ID",
    datetime: "Date",
    amount: "Amount",
    donor: "Donor",
    organizations: "Organizations",
    finalized: "Status",
    paymentMethod: "Paid by",
    companyName: "Company",
    companyCode: "Company code",
    transactionId: "Transaction ID",
    donationTransfer: "Transfer",
  };

  const FILTER_DEFS: FilterDef[] = [
    {
      type: "date-range",
      label: "Date",
      fromKey: "dateFrom",
      toKey: "dateTo",
    },
    {
      type: "boolean",
      key: "finalized",
      label: "Status",
      trueLabel: "Finalized",
      falseLabel: "Pending",
    },
    {
      type: "boolean",
      key: "hasCompany",
      label: "Company",
      trueLabel: "Has company",
      falseLabel: "No company",
    },
    {
      type: "boolean",
      key: "hasTransfer",
      label: "Transfer",
      trueLabel: "Has transfer",
      falseLabel: "No transfer",
    },
    {
      type: "boolean",
      key: "hasTransactionId",
      label: "Reconciled",
      trueLabel: "Has transaction ID",
      falseLabel: "No transaction ID",
    },
    {
      type: "text",
      key: "transactionId",
      label: "Transaction ID",
      placeholder: "16-digit archiving code",
    },
    {
      type: "number-range",
      label: "Amount",
      fromKey: "amountMin",
      toKey: "amountMax",
      unit: "€",
    },
  ];

  const FILTER_KEYS = [
    "dateFrom",
    "dateTo",
    "finalized",
    "hasCompany",
    "hasTransfer",
    "hasTransactionId",
    "transactionId",
    "amountMin",
    "amountMax",
  ];
  const filterParams: Record<string, string> = {};
  for (const k of FILTER_KEYS) {
    const value = searchParams.get(k);
    if (value !== null) filterParams[k] = value;
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">
            {pagination.total.toLocaleString()} donations
            {totals && (
              <>
                {" · "}
                <span className="font-medium text-foreground tabular-nums">
                  {formatAmount(totals.amount)}
                </span>
                {totals.pendingAmount > 0 &&
                  ` (incl. ${formatAmount(totals.pendingAmount)} pending)`}
              </>
            )}
          </p>
          <FilterBuilder
            filters={FILTER_DEFS}
            params={filterParams}
            onChange={pushUrl}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportCsvButton
            table="donations"
            sortBy={sortBy}
            sortDir={sortDir}
          />
          <ColumnPicker
            columns={tableColumns(table, columnLabels)}
            onToggle={setColumnVisible}
            isDefault={isDefault}
            onReset={resetColumnVisibility}
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-md border bg-background">
        <Table stickyHeader>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    aria-sort={ariaSort(header.column.id, sortBy, sortDir)}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="py-8 text-center text-muted-foreground"
                >
                  No donations found.
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <LinkedTableRow
                  key={row.id}
                  href={donationHref(row.original.id)}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </LinkedTableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>Rows per page:</span>
          <div className="flex gap-1">
            {PAGE_SIZES.map((size) => (
              <Button
                key={size}
                variant={pagination.pageSize === size ? "default" : "outline"}
                size="sm"
                className="h-7 w-10 px-0"
                onClick={() => pushUrl({ pageSize: String(size), page: "1" })}
              >
                {size}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">
            Page {pagination.page} of {pagination.pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => pushUrl({ page: String(pagination.page - 1) })}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page >= pagination.pageCount}
            onClick={() => pushUrl({ page: String(pagination.page + 1) })}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
