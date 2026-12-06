import { describe, it, expect } from "vitest";
import {
  escapeMarkdown,
  format,
  listedLabel,
  plainText,
  validatePrice,
  validateEmail,
} from "../string";

describe("format", () => {
  it("replaces a single placeholder", () => {
    expect(format("Hello <%= name %>", { name: "World" })).toBe("Hello World");
  });

  it("replaces multiple placeholders", () => {
    expect(
      format("<%= greeting %>, <%= name %>!", {
        greeting: "Hi",
        name: "Alice",
      }),
    ).toBe("Hi, Alice!");
  });

  it("replaces every occurrence of a placeholder", () => {
    expect(
      format("Dear <%= name %>, thank you, <%= name %>!", { name: "Mari" }),
    ).toBe("Dear Mari, thank you, Mari!");
  });

  it("inserts values literally, even with $ patterns", () => {
    expect(format("Hi <%= name %>", { name: "A$&B$1" })).toBe("Hi A$&B$1");
  });

  it("leaves unmatched placeholders untouched", () => {
    expect(format("Hello <%= name %>", {})).toBe("Hello <%= name %>");
  });
});

describe("validatePrice", () => {
  it("accepts valid prices", () => {
    expect(validatePrice("1")).toBe(true);
    expect(validatePrice("1.23")).toBe(true);
    expect(validatePrice("1,23")).toBe(true);
    expect(validatePrice("1.2")).toBe(true);
    expect(validatePrice("123")).toBe(true);
    expect(validatePrice("99")).toBe(true);
  });

  it("rejects invalid prices", () => {
    expect(validatePrice("1.")).toBe(false);
    expect(validatePrice("1,")).toBe(false);
    expect(validatePrice("1.234")).toBe(false);
    expect(validatePrice("0.23")).toBe(false);
    expect(validatePrice("0")).toBe(false);
    expect(validatePrice("01")).toBe(false);
    expect(validatePrice("")).toBe(false);
    expect(validatePrice("hehe")).toBe(false);
  });
});

describe("validateEmail", () => {
  it("accepts valid emails", () => {
    expect(validateEmail("test@example.com")).toBe(true);
    expect(validateEmail("user.name+tag@domain.co.uk")).toBe(true);
  });

  it("rejects invalid emails", () => {
    expect(validateEmail("notanemail")).toBe(false);
    expect(validateEmail("missing@")).toBe(false);
    expect(validateEmail("@nodomain")).toBe(false);
    expect(validateEmail("")).toBe(false);
  });
});

describe("escapeMarkdown", () => {
  it("keeps an address from turning into Markdown", () => {
    expect(escapeMarkdown("mari_liis*x@example.org")).toBe(
      "mari\\_liis\\*x@example\\.org",
    );
  });
});

describe("listedLabel", () => {
  it("is a label without its note, or the question mark of one that asks", () => {
    expect(listedLabel("Kellelt? (saaja näeb seda nime)")).toBe("Kellelt");
    expect(listedLabel("Isikukood (valikuline)")).toBe("Isikukood");
    expect(listedLabel("Saaja nimi")).toBe("Saaja nimi");
  });
});

describe("plainText", () => {
  it("keeps the words of markdown and drops its marks", () => {
    expect(
      plainText(
        "**AMF** gets [nets](https://example.org) to people.\n\n![x](y.png)More _here_.",
      ),
    ).toBe("AMF gets nets to people. More here.");
  });
});
