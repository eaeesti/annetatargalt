import { describe, it, expect } from "vitest";
import { taxNote } from "../../emails";

const config = {
  taxNoteText: "Your donation qualifies.",
  companyTaxNoteText: "<%= company %>'s donation qualifies.",
};

describe("a confirmation's paragraph on the tax refund", () => {
  it("is there for a donor who gave their ID code", () => {
    expect(taxNote(config, "49001010000", {})).toEqual({
      taxNote: "Your donation qualifies.\n\n",
      taxNoteHtml: "<p>Your donation qualifies.</p>\n\n",
    });
  });

  it("names the company, with its code, for a company's donation", () => {
    const note = taxNote(config, null, {
      companyName: "Example & Co",
      companyCode: "12345678",
    });
    expect(note.taxNote).toBe(
      "Example & Co (12345678)'s donation qualifies.\n\n",
    );
    expect(note.taxNoteHtml).toContain("Example &amp; Co (12345678)");
  });

  it("keeps an editor's line breaks as paragraphs", () => {
    const note = taxNote({ taxNoteText: "One.\nTwo." }, "49001010000", {});
    expect(note.taxNoteHtml).toBe("<p>One.</p>\n<p>Two.</p>\n\n");
    const blank = taxNote({ taxNoteText: "One.\n\nTwo." }, "49001010000", {});
    expect(blank.taxNoteHtml).toBe("<p>One.</p>\n<p>Two.</p>\n\n");
  });

  it("isn't there without an ID code, or with half a company", () => {
    const none = { taxNote: "", taxNoteHtml: "" };
    expect(taxNote(config, null, {})).toEqual(none);
    expect(taxNote(config, "", { companyName: "Example" })).toEqual(none);
    expect(taxNote({}, "49001010000", {})).toEqual(none);
  });
});
