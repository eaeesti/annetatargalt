import { execFileSync } from "node:child_process";
import { DATABASE } from "../stack/config.ts";

/**
 * Runs a statement in the stack's donations database, as psql does, with
 * `values` as psql variables (:'name' in the statement, quoted for it), and
 * returns the first column of each row. For what the site can't do in a
 * test's time: days passing for a gift.
 */
export function sql(
  statement: string,
  values: Record<string, string | number> = {},
): string[] {
  const variables = Object.entries(values).flatMap(([name, value]) => [
    "-v",
    `${name}=${value}`,
  ]);
  const output = execFileSync(
    "psql",
    [
      "-X",
      "-q",
      "-t",
      "-A",
      "-v",
      "ON_ERROR_STOP=1",
      ...variables,
      "-d",
      DATABASE.donations,
    ],
    {
      // From stdin, where psql fills in the variables
      input: statement,
      encoding: "utf8",
      env: {
        ...process.env,
        PGHOST: DATABASE.host,
        PGPORT: DATABASE.port,
        PGUSER: DATABASE.user,
        PGPASSWORD: DATABASE.password,
      },
    },
  );
  return output.split("\n").filter(Boolean);
}

/** The gift its donor, by their address, gave: its id. */
export function giftOf(donorEmail: string): number {
  const [id] = sql(
    `SELECT g.id FROM gifts g
      JOIN donations d ON d.id = g.donation_id
      JOIN donors o ON o.id = d.donor_id
      WHERE o.email = :'email' ORDER BY g.id DESC LIMIT 1`,
    { email: donorEmail },
  );
  if (!id) throw new Error(`No gift from ${donorEmail}`);
  return Number(id);
}

/** The database's clock, in UTC as its columns are. */
const NOW = "(now() at time zone 'utc')";

/** A gift's email due now, as if its day had come. */
export function dueNow(giftId: number) {
  sql(
    `UPDATE gifts SET send_at = ${NOW} - interval '1 minute' WHERE id = :id`,
    { id: giftId },
  );
}

/**
 * A gift its recipient got two days ago, with a day left to choose: due a
 * reminder.
 */
export function chooseByTomorrow(giftId: number) {
  sql(
    `UPDATE gifts SET sent_at = ${NOW} - interval '2 days',
      choose_by = ${NOW} + interval '1 day' WHERE id = :id`,
    { id: giftId },
  );
}

/** A gift whose recipient's time to choose has run out. */
export function outOfTime(giftId: number) {
  sql(
    `UPDATE gifts SET choose_by = ${NOW} - interval '1 minute' WHERE id = :id`,
    { id: giftId },
  );
}

/** A gift settled where it goes, or done with, more than two weeks ago. */
export function doneLongAgo(giftId: number) {
  sql(
    `UPDATE gifts SET chosen_at = ${NOW} - interval '15 days',
      sent_at = ${NOW} - interval '16 days' WHERE id = :id`,
    { id: giftId },
  );
}

/** A column of a gift, as text ("" for null). */
export function giftField(giftId: number, column: string): string {
  if (!/^[a-z_]+$/.test(column)) throw new Error(`No column ${column}`);
  const [value] = sql(
    `SELECT coalesce(${column}::text, '') FROM gifts WHERE id = :id`,
    {
      id: giftId,
    },
  );
  return value ?? "";
}

/**
 * Where the last donation from this address goes, as the database has it:
 * cents by organization.
 */
export function splitOf(donorEmail: string): Record<string, number> {
  const rows = sql(
    `SELECT od.organization_internal_id || '=' || od.amount
      FROM organization_donations od
      WHERE od.donation_id = (SELECT d.id FROM donations d
        JOIN donors o ON o.id = d.donor_id
        WHERE o.email = :'email' ORDER BY d.id DESC LIMIT 1)`,
    { email: donorEmail },
  );
  return Object.fromEntries(
    rows.map((row) => {
      const [organization = "", cents = "0"] = row.split("=");
      return [organization, Number(cents)];
    }),
  );
}

/** Whether the donor with this address gets the newsletter. */
export function newsletterOf(email: string): boolean {
  const [value] = sql(
    `SELECT newsletter FROM donors WHERE email = :'email' ORDER BY id DESC LIMIT 1`,
    { email },
  );
  return value === "t";
}
