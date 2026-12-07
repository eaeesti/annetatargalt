import { describe, it, expect } from "vitest";
import {
  chooseByFor,
  giftSendAt,
  giftSettings,
  normalPhone,
  parseGift,
  splitByPercent,
  validatePhone,
} from "../gift";
import { giftEmail } from "../gift-email";
import { GIFT_WRAPPERS, giftWrapper, wrapperKey } from "../gift-wrappers";
import { idFromSignedToken, signedIdToken } from "../signed-id";

// 5 December 2026, 18:00 in Tallinn
const NOW = new Date("2026-12-05T16:00:00.000Z");

const SPLIT = [
  { organizationInternalId: "people", percent: 30 },
  { organizationInternalId: "animals", percent: 30 },
  { organizationInternalId: "planet", percent: 30 },
  { organizationInternalId: "us", percent: 10 },
];

describe("giftSettings", () => {
  it("reads the settings, with the minimum in cents", () => {
    expect(
      giftSettings({
        giftMinimumAmount: 5,
        giftChooseDays: 7,
        giftDefaultSplit: SPLIT,
      }),
    ).toEqual({ minimumCents: 500, chooseDays: 7, defaultSplit: SPLIT });
  });

  it("is null for a split that isn't 100%, or settings left out", () => {
    const split = [{ organizationInternalId: "people", percent: 90 }];
    expect(
      giftSettings({
        giftMinimumAmount: 5,
        giftChooseDays: 7,
        giftDefaultSplit: split,
      }),
    ).toBeNull();
    expect(
      giftSettings({ giftChooseDays: 7, giftDefaultSplit: SPLIT }),
    ).toBeNull();
    expect(
      giftSettings({ giftMinimumAmount: 5, giftDefaultSplit: SPLIT }),
    ).toBeNull();
  });
});

describe("splitByPercent", () => {
  it("splits whole percents into cents that add up", () => {
    expect(splitByPercent(1000, SPLIT)).toEqual([
      { organizationInternalId: "people", amount: 300 },
      { organizationInternalId: "animals", amount: 300 },
      { organizationInternalId: "planet", amount: 300 },
      { organizationInternalId: "us", amount: 100 },
    ]);
    const odd = splitByPercent(777, SPLIT);
    expect(odd.reduce((sum, { amount }) => sum + amount, 0)).toBe(777);
    // 233.1 rounded down three times and 77.7 once: the cent left over
    // to the largest remainder.
    expect(odd.map(({ amount }) => amount)).toEqual([233, 233, 233, 78]);
  });

  it("ends for a total too big to count in cents exactly", () => {
    expect(splitByPercent(1.029e49, SPLIT)).toHaveLength(4);
  });
});

describe("giftSendAt", () => {
  it("is now, for now", () => {
    expect(giftSendAt("now", "email", NOW)).toBe(NOW);
  });

  it("is the hour on the day in Tallinn, for an email", () => {
    expect(
      giftSendAt({ date: "2026-12-24", hour: 9 }, "email", NOW)?.toISOString(),
    ).toBe("2026-12-24T07:00:00.000Z");
  });

  it("is the start of the day, for a call, today included until 18:00", () => {
    expect(giftSendAt({ date: "2026-12-24" }, "call", NOW)?.toISOString()).toBe(
      "2026-12-23T22:00:00.000Z",
    );
    // 17:59 and 18:00 in Tallinn
    const before = new Date("2026-12-05T15:59:00.000Z");
    const after = new Date("2026-12-05T16:00:00.000Z");
    expect(giftSendAt({ date: "2026-12-05" }, "call", before)).not.toBeNull();
    expect(giftSendAt({ date: "2026-12-05" }, "call", after)).toBeNull();
    expect(giftSendAt({ date: "2026-12-06" }, "call", after)).not.toBeNull();
  });

  it("refuses a time that's past, too far ahead, or not one", () => {
    expect(giftSendAt({ date: "2026-12-05", hour: 17 }, "email", NOW)).toBe(
      null,
    );
    expect(giftSendAt({ date: "2026-12-04" }, "call", NOW)).toBeNull();
    expect(giftSendAt({ date: "2027-01-07", hour: 9 }, "email", NOW)).toBe(
      null,
    );
    expect(giftSendAt({ date: "2026-12-32", hour: 9 }, "email", NOW)).toBe(
      null,
    );
    expect(giftSendAt({ date: "2026-12-24" }, "email", NOW)).toBeNull();
    expect(giftSendAt({ date: "2026-12-24", hour: 24 }, "email", NOW)).toBe(
      null,
    );
  });

  it("is the hour on a Tallinn clock on the days the clocks change", () => {
    const at = (date: string, hour: number, now: Date) =>
      giftSendAt({ date, hour }, "email", now)?.toISOString();
    // Back an hour at 04:00 on 25 October 2026: 09:00 is UTC+2 by then
    const october = new Date("2026-10-20T10:00:00Z");
    expect(at("2026-10-25", 9, october)).toBe("2026-10-25T07:00:00.000Z");
    expect(at("2026-10-25", 0, october)).toBe("2026-10-24T21:00:00.000Z");
    expect(at("2026-10-25", 23, october)).toBe("2026-10-25T21:00:00.000Z");
    // 03:00 is there twice: its second time
    expect(at("2026-10-25", 3, october)).toBe("2026-10-25T01:00:00.000Z");
    // On at 03:00 on 28 March 2027: 09:00 is UTC+3 by then
    const march = new Date("2027-03-20T10:00:00Z");
    expect(at("2027-03-28", 9, march)).toBe("2027-03-28T06:00:00.000Z");
    expect(at("2027-03-28", 23, march)).toBe("2027-03-28T20:00:00.000Z");
    expect(at("2027-03-28", 2, march)).toBe("2027-03-28T00:00:00.000Z");
    // 03:00 isn't there: the hour after it
    expect(at("2027-03-28", 3, march)).toBe("2027-03-28T01:00:00.000Z");
  });
});

describe("phone numbers", () => {
  it("takes 7 to 15 digits with spaces, dashes and brackets", () => {
    expect(validatePhone("+372 5123 4567")).toBe(true);
    expect(validatePhone("(0) 5123-4567")).toBe(true);
    expect(validatePhone("12345")).toBe(false);
    expect(validatePhone("5123 4567 call me")).toBe(false);
    expect(normalPhone("+372 5123 4567")).toBe("+37251234567");
  });
});

describe("parseGift", () => {
  const email = {
    delivery: "email",
    recipientName: " Mari ",
    senderName: "Jaan",
    recipientEmail: "mari@example.org",
    message: "Häid jõule!",
    wrapper: "frost",
    locale: "en",
    sendNow: true,
    chooser: "recipient",
  };

  it("takes an email gift", () => {
    expect(parseGift(email, NOW)).toEqual({
      ok: true,
      value: {
        delivery: "email",
        recipientName: "Mari",
        senderName: "Jaan",
        recipientEmail: "mari@example.org",
        recipientPhone: null,
        message: "Häid jõule!",
        // The paper itself, for the gift to keep
        wrapper: giftWrapper("frost"),
        locale: "en",
        sendAt: NOW,
        chooser: "recipient",
        replyTo: null,
      },
    });
  });

  it("takes a call, without what's only for an email", () => {
    const parsed = parseGift(
      {
        ...email,
        delivery: "call",
        recipientPhone: "5123 4567",
        sendNow: false,
        sendDate: "2026-12-24",
      },
      NOW,
    );
    expect(parsed.ok && parsed.value).toMatchObject({
      recipientEmail: null,
      recipientPhone: "51234567",
      wrapper: null,
      chooser: "donor",
    });
  });

  it("drops NUL characters, which the database refuses", () => {
    const parsed = parseGift(
      { ...email, recipientName: "Ma\0ri", message: "Häid\0 jõule!" },
      NOW,
    );
    expect(parsed.ok && parsed.value).toMatchObject({
      recipientName: "Mari",
      message: "Häid jõule!",
    });
  });

  it("refuses what's missing or too long", () => {
    expect(parseGift({ ...email, recipientName: " " }, NOW).ok).toBe(false);
    expect(parseGift({ ...email, senderName: "" }, NOW).ok).toBe(false);
    expect(parseGift({ ...email, recipientEmail: "mari" }, NOW).ok).toBe(false);
    expect(parseGift({ ...email, wrapper: "plain" }, NOW).ok).toBe(false);
    expect(parseGift({ ...email, chooser: "us" }, NOW).ok).toBe(false);
    expect(parseGift({ ...email, message: "x".repeat(501) }, NOW).ok).toBe(
      false,
    );
    expect(
      parseGift(
        {
          ...email,
          delivery: "call",
          recipientPhone: "51234567",
          message: "x".repeat(201),
        },
        NOW,
      ).ok,
    ).toBe(false);
    expect(parseGift(null, NOW).ok).toBe(false);
  });
});

describe("parseGift, every way a gift can be", () => {
  const ways = GIFT_WRAPPERS.flatMap(({ id: wrapper }) =>
    (["et", "en"] as const).flatMap((locale) =>
      (["donor", "recipient"] as const).flatMap((chooser) =>
        [true, false].map((sendNow) => ({ wrapper, locale, chooser, sendNow })),
      ),
    ),
  );

  it.each(ways)(
    "takes an email on $wrapper paper in $locale, $chooser choosing, now: $sendNow",
    ({ wrapper, locale, chooser, sendNow }) => {
      const parsed = parseGift(
        {
          delivery: "email",
          recipientName: "Mari",
          senderName: "Jaan",
          recipientEmail: "mari@example.org",
          wrapper,
          locale,
          chooser,
          sendNow,
          sendDate: "2026-12-24",
          sendHour: 9,
        },
        NOW,
      );
      expect(parsed.ok && parsed.value).toMatchObject({
        delivery: "email",
        wrapper: giftWrapper(wrapper),
        locale,
        chooser,
        recipientPhone: null,
        message: null,
        sendAt: sendNow ? NOW : new Date("2026-12-24T07:00:00.000Z"),
      });
    },
  );

  it.each(["et", "en"] as const)(
    "takes a call in %s, the donor choosing whatever's asked",
    (locale) => {
      for (const chooser of ["donor", "recipient"]) {
        const parsed = parseGift(
          {
            delivery: "call",
            recipientName: "Mari",
            senderName: "Jaan",
            recipientPhone: "+372 5123 4567",
            recipientEmail: "mari@example.org",
            wrapper: "frost",
            locale,
            chooser,
            sendDate: "2026-12-24",
            sendHour: 9,
          },
          NOW,
        );
        expect(parsed.ok && parsed.value).toMatchObject({
          delivery: "call",
          locale,
          chooser: "donor",
          recipientEmail: null,
          recipientPhone: "+37251234567",
          wrapper: null,
          sendAt: new Date("2026-12-23T22:00:00.000Z"),
        });
      }
    },
  );

  it("refuses a call now, or on a day gone: it's on a day to come", () => {
    const call = {
      delivery: "call",
      recipientName: "Mari",
      senderName: "Jaan",
      recipientPhone: "+372 5123 4567",
    };
    expect(parseGift({ ...call, sendNow: true }, NOW).ok).toBe(false);
    expect(parseGift({ ...call, sendDate: "2026-12-04" }, NOW).ok).toBe(false);
  });

  it("keeps a language it doesn't know as Estonian", () => {
    const parsed = parseGift(
      {
        delivery: "email",
        recipientName: "Mari",
        senderName: "Jaan",
        recipientEmail: "mari@example.org",
        wrapper: "frost",
        locale: "de",
        chooser: "donor",
        sendNow: true,
      },
      NOW,
    );
    expect(parsed.ok && parsed.value.locale).toBe("et");
  });
});

describe("splitByPercent, for every amount", () => {
  it("adds up to the whole, with no empty share", () => {
    for (let cents = 500; cents <= 20_000; cents++) {
      const split = splitByPercent(cents, SPLIT);
      expect(split.reduce((sum, { amount }) => sum + amount, 0)).toBe(cents);
      expect(split.every(({ amount }) => amount > 0)).toBe(true);
    }
  });
});

describe("chooseByFor", () => {
  it("is the end of the day, in Tallinn, so many days later", () => {
    expect(chooseByFor(NOW, 7).toISOString()).toBe("2026-12-12T21:59:59.999Z");
    // Sent at 01:00 on the 6th in Tallinn, still the 5th in UTC: from the 6th
    expect(chooseByFor(new Date("2026-12-05T23:00:00Z"), 7).toISOString()).toBe(
      "2026-12-13T21:59:59.999Z",
    );
  });
});

describe("gift links", () => {
  it("are for one purpose only", () => {
    const token = signedIdToken("gift", 42, "secret");
    expect(idFromSignedToken("gift", token, "secret")).toBe(42);
    expect(idFromSignedToken("email-preferences", token, "secret")).toBeNull();
    expect(idFromSignedToken("gift", token, "other")).toBeNull();
    expect(idFromSignedToken("gift", "42.x", "secret")).toBeNull();
  });
});

describe("giftEmail", () => {
  const content = {
    locale: "et" as const,
    wrapper: giftWrapper("frost"),
    boxUrl: "https://example.org/api/gift/box/1/0123456789abcdef",
    logo: null,
    footer: "Anneta Targalt",
    heading: "Mari, sulle on kingitus!",
    paragraphs: ["Jaan annetas sinu nimel 50 €."],
    message: { text: "<b>Häid</b>\njõule!", from: "Jaan" },
    summary: {
      title: "Annetus läheb:",
      lines: [{ name: "Fond", amount: "50 €" }],
    },
    button: null,
    about: null,
  };

  it("gives inboxes its heading and first words to show", () => {
    const { html } = giftEmail(content);
    // The first text in it
    const first = html.indexOf("Mari, sulle on kingitus! Jaan annetas");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(html.indexOf("<h1"));
  });

  it("escapes the donor's message and keeps its lines", () => {
    const { html, text } = giftEmail(content);
    expect(html).toContain("&lt;b&gt;Häid&lt;/b&gt;<br>jõule!");
    expect(html).not.toContain("<b>Häid");
    expect(text).toContain('"<b>Häid</b>\njõule!"\nJaan');
    expect(text).toContain("Fond: 50 €");
  });

  it("shows the box as one picture, on the paper's colour", () => {
    const { html } = giftEmail(content);
    expect(html).toContain(
      'src="https://example.org/api/gift/box/1/0123456789abcdef"',
    );
    expect(html).toContain(`bgcolor="${content.wrapper.paper}"`);
    // Not the pattern's characters, which mail apps draw each their way
    for (const character of Object.keys(content.wrapper.inks)) {
      expect(html).not.toContain(character);
    }
  });

  it("keys papers by how they look, not by their ids", () => {
    const frost = giftWrapper("frost");
    expect(wrapperKey(frost)).toMatch(/^[0-9a-f]{16}$/);
    expect(wrapperKey({ ...frost, id: "other" })).toBe(wrapperKey(frost));
    expect(wrapperKey({ ...frost, ribbon: "#000000" })).not.toBe(
      wrapperKey(frost),
    );
  });

  it("draws no pattern character Gmail would turn into an emoji", () => {
    // Unicode's Emoji property, as Gmail goes by
    const emoji = /\p{Emoji}/u;
    for (const { pattern } of GIFT_WRAPPERS) {
      for (const character of pattern.join("").replaceAll(" ", "")) {
        expect(emoji.test(character), character).toBe(false);
      }
    }
  });

  it("has the button's link", () => {
    const { html, text } = giftEmail({
      ...content,
      button: { text: "Ava kingitus", url: "https://example.org/a#gift=1" },
    });
    expect(html).toContain('href="https://example.org/a#gift=1"');
    expect(text).toContain("Ava kingitus: https://example.org/a#gift=1");
  });
});
