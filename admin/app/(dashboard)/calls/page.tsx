import type { Metadata } from "next";
import { strapiAdmin } from "../../../lib/api";
import { readJson } from "../../../lib/read-json";
import { formatEuros } from "../../../lib/money";
import { currentDay, formatDate, isoDay } from "../../../lib/dates";
import { Card, CardContent } from "../../../components/ui/card";
import { Badge } from "../../../components/ui/badge";
import { EntityLink } from "../../../components/entity-link";
import { donationHref } from "../../../lib/entity-links";
import { CalledButton } from "./_components/called-button";

export const metadata: Metadata = { title: "Calls" };

interface Call {
  id: number;
  /** The start of the day to call on */
  day: string;
  recipientName: string;
  senderName: string;
  recipientPhone: string | null;
  message: string | null;
  locale: string;
  donationId: number;
  amount: number;
  donorName: string;
  split: { title: string; amount: number }[];
}

/**
 * The gifts whose recipients the team is to call, by day: who to call,
 * who it's from, the message to read out and where the donation went.
 */
export default async function CallsPage() {
  const res = await strapiAdmin("/api/admin-panel/gifts/calls", {
    cache: "no-store",
  });
  if (!res.ok) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Calls</h1>
        <p className="text-destructive">
          Failed to load the calls. Please try again later.
        </p>
      </div>
    );
  }
  const { data } = await readJson<{ data: Call[] }>(res);
  const today = currentDay();

  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Calls</h1>
        <p className="text-sm text-muted-foreground">
          Gifts whose recipients we call, by day. Marking one called deletes its
          phone number.
        </p>
      </div>
      {data.length === 0 && (
        <p className="text-muted-foreground">No calls to make.</p>
      )}
      {data.map((call) => {
        const day = isoDay(call.day);
        return (
          <Card key={call.id}>
            <CardContent className="flex flex-col gap-4 sm:flex-row sm:justify-between">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{formatDate(call.day)}</span>
                  {day < today && <Badge variant="destructive">Overdue</Badge>}
                  {day === today && <Badge>Today</Badge>}
                  <Badge variant="outline">{call.locale}</Badge>
                </div>
                <p>
                  <span className="font-medium">{call.recipientName}</span>
                  {call.recipientPhone && (
                    <a
                      href={`tel:${call.recipientPhone}`}
                      className="ml-2 font-mono text-primary underline"
                    >
                      {call.recipientPhone}
                    </a>
                  )}
                </p>
                <p className="text-sm">
                  From <span className="font-medium">{call.senderName}</span>
                  {" · "}
                  {formatEuros(call.amount)}
                  {" · "}
                  <EntityLink href={donationHref(call.donationId)}>
                    Donation #{call.donationId}
                  </EntityLink>
                  {call.donorName && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({call.donorName})
                    </span>
                  )}
                </p>
                {call.message && (
                  <blockquote className="border-l-2 pl-3 text-sm whitespace-pre-line italic">
                    {call.message}
                  </blockquote>
                )}
                <ul className="text-sm text-muted-foreground">
                  {call.split.map((share) => (
                    <li key={share.title}>
                      {share.title}: {formatEuros(share.amount)}
                    </li>
                  ))}
                </ul>
              </div>
              <CalledButton giftId={call.id} />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
