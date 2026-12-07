import { DrizzleQueryError } from "drizzle-orm";
import { withoutEmailAddresses } from "./string";

/**
 * What went wrong, to log or keep: the error's message without the email
 * addresses in it, as a mail server's reply that repeats the address it
 * refused. For a failed database query, only the database's reason: the
 * query's own message repeats every value it was given, a donor's or a
 * gift's names, addresses and message among them.
 */
export function describeError(error: unknown): string {
  const reason =
    error instanceof DrizzleQueryError
      ? error.cause instanceof Error
        ? error.cause.message
        : "A database query failed"
      : error instanceof Error
        ? error.message
        : String(error);
  return withoutEmailAddresses(reason);
}
