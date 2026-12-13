import { describe, expect, it } from "vitest";
import { unfinished } from "../unfinished";

describe("unfinished", () => {
  it("names the fields still holding the step up, empty apart from wrong", () => {
    expect(
      unfinished([
        {
          field: "first_name",
          blocking: false,
          empty: false,
          label: "Eesnimi",
        },
        { field: "email", blocking: true, empty: true, label: "E-post" },
        { field: "id_code", blocking: true, empty: false, label: "Isikukood" },
        { field: "bank", blocking: false, empty: true, label: "Pank" },
        { field: "terms", blocking: true, empty: true, label: null },
      ]),
    ).toEqual({ missing: "email,terms", invalid: "id_code" });
  });

  it("says none when nothing holds it up", () => {
    expect(
      unfinished([
        { field: "email", blocking: false, empty: false, label: "E-post" },
      ]),
    ).toEqual({ missing: "none", invalid: "none" });
  });
});
