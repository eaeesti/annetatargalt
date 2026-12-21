import { describe, it, expect } from "vitest";
import { format } from "../string";

describe("format", () => {
  it("replaces every occurrence of a placeholder", () => {
    // Emails greet and thank the donor by name: the closing one used to stay
    // a literal "<%= firstName %>".
    expect(
      format("Hea <%= firstName %> … Suur tänu, <%= firstName %>!", {
        firstName: "Mari",
      }),
    ).toBe("Hea Mari … Suur tänu, Mari!");
  });

  it("replaces several placeholders", () => {
    expect(
      format("<%= amount %><%= currency %>", { amount: "25", currency: "€" }),
    ).toBe("25€");
  });

  it("inserts values literally, even with $ patterns", () => {
    expect(format("Hi <%= name %>", { name: "A$&B$1" })).toBe("Hi A$&B$1");
  });

  it("never fills in a field inside a value", () => {
    expect(
      format("Hi <%= name %>", { name: "<%= secret %>", secret: "x" }),
    ).toBe("Hi <%= secret %>");
  });

  it("takes fields with or without spaces", () => {
    expect(format("<%=name%>, <%=  name  %>", { name: "Mari" })).toBe(
      "Mari, Mari",
    );
  });

  it("fills in nothing for null or undefined, and numbers as they are", () => {
    expect(
      format("<%= a %>|<%= b %>|<%= c %>", { a: null, b: undefined, c: 25 }),
    ).toBe("||25");
  });

  it("leaves a field it has no value for as written", () => {
    expect(format("Hi <%= name %>", {})).toBe("Hi <%= name %>");
    expect(format("<%= toString %>", {})).toBe("<%= toString %>");
  });

  // An editor's text is only text: lodash's template ran these.
  it("runs nothing in a text", () => {
    for (const text of [
      "<% throw new Error('ran') %>",
      "<%- process.env.SECRET %>",
      "<% print(1 + 1) %>",
      "${process.env.SECRET}",
    ]) {
      expect(format(text, { name: "Mari" })).toBe(text);
    }
  });
});
