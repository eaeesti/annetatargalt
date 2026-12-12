import { describe, it, expect } from "vitest";
import { loggedError } from "../error-reporting";

describe("an error as Strapi's logger writes it", () => {
  it("becomes the error again, with its stack", () => {
    const error = loggedError(
      "boom\nTypeError: boom\n    at run (/app/dist/x.js:9:29)\n    at next (/app/dist/y.js:1:2)",
    );
    expect(error?.name).toBe("TypeError");
    expect(error?.message).toBe("boom");
    expect(error?.stack).toBe(
      "TypeError: boom\n    at run (/app/dist/x.js:9:29)\n    at next (/app/dist/y.js:1:2)",
    );
  });

  it("is titled by its message's first line, which says what failed", () => {
    const error = loggedError(
      "Failed query: insert into donors (first_name) values ($1)\nparams: Jaan\nDrizzleQueryError: Failed query: insert into donors (first_name) values ($1)\nparams: Jaan\n    at run (/app/dist/x.js:9:29)",
    );
    expect(error?.name).toBe("DrizzleQueryError");
    expect(error?.message).toBe(
      "Failed query: insert into donors (first_name) values ($1)",
    );
  });

  it("logged as only its stack, takes the message from it", () => {
    const error = loggedError(
      "RangeError: too far\n    at run (/app/x.js:1:1)",
    );
    expect(error?.name).toBe("RangeError");
    expect(error?.message).toBe("too far");
  });

  it("is a message without a stack", () => {
    expect(loggedError("Donation 5's email wasn't sent")).toBeNull();
  });
});
