import { describe, it, expect } from "vitest";
import { DrizzleQueryError } from "drizzle-orm";
import { describeError } from "../describe-error";

describe("describeError", () => {
  it("keeps a failed query's reason, not the values it was given", () => {
    const error = new DrizzleQueryError(
      'insert into "gifts" ("recipient_name", "message") values ($1, $2)',
      ["Mari Maasikas", "Häid pühi!"],
      new Error("invalid byte sequence for encoding UTF8: 0x00"),
    );
    expect(describeError(error)).toBe(
      "invalid byte sequence for encoding UTF8: 0x00",
    );
  });

  it("is any other error's message, without email addresses", () => {
    expect(
      describeError(new Error("550 <mari@example.org>: no such user")),
    ).toBe("550 <<address>>: no such user");
    expect(describeError("timeout")).toBe("timeout");
  });
});
