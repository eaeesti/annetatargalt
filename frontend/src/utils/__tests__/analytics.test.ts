import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyticsUrl,
  LEAVING_WAIT_MS,
  track,
  trackBeforeLeaving,
  trackPageview,
} from "../analytics";

type Umami = NonNullable<Window["umami"]>;
type Plausible = NonNullable<Window["plausible"]>;

// The thank-you page, whose order token mustn't reach the analytics
const PAGE = "https://example.org/aitah?order-token=SECRET&utm_source=mail";
const COUNTED_AS = "https://example.org/aitah?utm_source=mail";

let plausible: ReturnType<typeof vi.fn<Plausible>>;
let umami: { track: ReturnType<typeof vi.fn<Umami["track"]>> };
let onLoad: (() => void)[];

function stubBrowser({ loaded = true, scripts = true } = {}) {
  // The script marks itself as having run
  plausible = Object.assign(vi.fn<Plausible>(), { l: true });
  umami = { track: vi.fn<Umami["track"]>() };
  onLoad = [];
  vi.stubGlobal("window", {
    plausible: scripts ? plausible : undefined,
    umami: scripts ? umami : undefined,
    addEventListener: (_: string, listener: () => void) =>
      onLoad.push(listener),
  });
  vi.stubGlobal("document", { readyState: loaded ? "complete" : "loading" });
  vi.stubGlobal("location", { href: PAGE });
}

beforeEach(() => stubBrowser());
afterEach(() => vi.unstubAllGlobals());

describe("track", () => {
  it("sends Umami the event with its properties, leaving out unset ones", () => {
    track("donation:submitted", {
      type: "recurring",
      amount: 20,
      amount_preset: true,
      tip_percent: 0,
      causes: 1,
      charities: 1,
      fund_only: true,
      custom_split: false,
      payment_method: undefined,
      company: false,
      dedication: false,
      newsletter: false,
      from_link: true,
    });

    expect(umami.track).toHaveBeenCalledWith("donation:submitted", {
      type: "recurring",
      amount: 20,
      amount_preset: true,
      tip_percent: 0,
      causes: 1,
      charities: 1,
      fund_only: true,
      custom_split: false,
      company: false,
      dedication: false,
      newsletter: false,
      from_link: true,
    });
  });

  it("sends Umami an event without properties as just its name", () => {
    track("page:not-found");

    expect(umami.track).toHaveBeenCalledWith("page:not-found", undefined);
  });

  // Plausible's goals are counted by these names, so they mustn't change
  // while it runs.
  const oldNames: [() => void, string][] = [
    [
      () => track("button:clicked", { button: "hero-donate-button" }),
      "hero-donate-button",
    ],
    [
      () => track("faq:expanded", { question: "faq-tax-deductible" }),
      "faq-tax-deductible",
    ],
    [() => track("page:not-found"), "404"],
    [
      () =>
        track("donation-form:step-opened", { step: "info", type: "onetime" }),
      "donation-info-stage",
    ],
    [
      () =>
        track("donation:submitted", {
          type: "onetime",
          amount: 20,
          amount_preset: false,
          tip_percent: 5,
          causes: 2,
          charities: 3,
          fund_only: false,
          custom_split: true,
          payment_method: "card",
          company: false,
          dedication: false,
          newsletter: true,
          from_link: false,
        }),
      "donation-clicked",
    ],
    [
      () => track("donation:failed", { type: "onetime", reason: "server" }),
      "donation-error",
    ],
    [
      () => track("recurring-donation:created", { amount: 20 }),
      "donation-recurring-created",
    ],
    [
      () =>
        track("donation:paid", { revenue: 21, currency: "EUR", gift: false }),
      "donation-paid",
    ],
    [
      () => track("foreign-donation:submitted", { amount: 20 }),
      "foreign-donation-clicked",
    ],
    [
      () => track("foreign-donation:failed", { reason: "network" }),
      "foreign-donation-error",
    ],
    [() => track("contact-form:sent"), "contact-form-sent"],
    [
      () => track("income:calculated", { adults: 2, children: 1 }),
      "income-calculated",
    ],
    [
      () => track("income-comparison:changed", { amount: 40 }),
      "income-comparison-changed",
    ],
    [
      () => track("income:shared", { network: "bluesky" }),
      "income-shared-bluesky",
    ],
  ];
  it.each(
    oldNames.map(([send, oldName]): [string, () => void] => [oldName, send]),
  )("sends Plausible %s, the name it always had", (oldName, send) => {
    send();

    expect(plausible.mock.calls).toEqual([[oldName, { u: COUNTED_AS }]]);
  });

  // Plausible would need a goal for each, and gets no properties: these
  // are Umami's alone.
  const newEvents: [string, () => void][] = [
    [
      "donation-form:started",
      () => track("donation-form:started", { from_link: false }),
    ],
    [
      "cause:toggled",
      () => track("cause:toggled", { cause: "GW-TCF", chosen: true }),
    ],
    [
      "charity-picker:opened",
      () => track("charity-picker:opened", { cause: "GW-TCF" }),
    ],
    [
      "charity-picker:confirmed",
      () =>
        track("charity-picker:confirmed", {
          cause: "GW-TCF",
          charities: 2,
          fund_only: false,
        }),
    ],
    [
      "donation-split:changed",
      () => track("donation-split:changed", { how: "moved" }),
    ],
    ["donation-form:went-back", () => track("donation-form:went-back")],
    [
      "payment:not-paid",
      () => track("payment:not-paid", { form: "gift", pending: true }),
    ],
    ["gift-form:started", () => track("gift-form:started")],
    [
      "gift-form:step-opened",
      () => track("gift-form:step-opened", { step: "details" }),
    ],
    ["gift-preview:opened", () => track("gift-preview:opened")],
    ["gift:opened", () => track("gift:opened", { chooser: "recipient" })],
  ];
  it.each(newEvents)(
    "sends %s to Umami only, as it came after Plausible's goals",
    (name, send) => {
      send();

      expect(umami.track.mock.calls.map(([sent]) => sent)).toEqual([name]);
      expect(plausible).not.toHaveBeenCalled();
    },
  );

  it("holds events from before the scripts ran until the page has loaded", () => {
    stubBrowser({ loaded: false, scripts: false });

    track("donation:paid", { revenue: 21, currency: "EUR", gift: false });
    track("page:not-found");

    // Plausible's queue is the one its script reads when it starts
    expect(window.plausible?.q).toEqual([
      ["donation-paid", { u: COUNTED_AS }],
      ["404", { u: COUNTED_AS }],
    ]);

    window.umami = umami;
    for (const listener of onLoad) listener();
    expect(onLoad).toHaveLength(1);
    expect(umami.track.mock.calls).toEqual([
      ["donation:paid", { revenue: 21, currency: "EUR", gift: false }],
      ["page:not-found", undefined],
    ]);
  });

  it("drops Umami's events after the page loaded without it: it was blocked", () => {
    stubBrowser({ loaded: true, scripts: false });

    track("contact-form:sent");

    expect(onLoad).toHaveLength(0);
  });
});

describe("trackBeforeLeaving", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function settled(promise: Promise<void>) {
    let done = false;
    void promise.then(() => (done = true));
    return () => done;
  }

  it("resolves once both have sent it", async () => {
    const isDone = settled(
      trackBeforeLeaving("recurring-donation:created", { amount: 20 }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(umami.track).toHaveBeenCalledWith("recurring-donation:created", {
      amount: 20,
    });
    // Umami has sent it; Plausible hasn't called back yet
    expect(isDone()).toBe(false);

    const [[oldName, options]] = plausible.mock.calls;
    expect(oldName).toBe("donation-recurring-created");
    expect(options.u).toBe(COUNTED_AS);
    options.callback?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(isDone()).toBe(true);
  });

  it("gives up waiting after a while, so the visitor still goes on", async () => {
    const isDone = settled(
      trackBeforeLeaving("recurring-donation:created", { amount: 20 }),
    );

    await vi.advanceTimersByTimeAsync(LEAVING_WAIT_MS - 1);
    expect(isDone()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(isDone()).toBe(true);
  });

  it("doesn't wait for an Umami that was blocked", async () => {
    stubBrowser({ loaded: true, scripts: false });
    window.plausible = plausible;
    const isDone = settled(
      trackBeforeLeaving("recurring-donation:created", { amount: 20 }),
    );

    plausible.mock.calls[0][1].callback?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(isDone()).toBe(true);
  });

  it("resolves for an event from before the page loaded once it's sent", async () => {
    stubBrowser({ loaded: false, scripts: false });
    const isDone = settled(
      trackBeforeLeaving("recurring-donation:created", { amount: 20 }),
    );
    window.plausible = Object.assign(window.plausible ?? plausible, {
      l: true,
    });
    window.plausible.q?.[0]?.[1].callback?.();

    window.umami = umami;
    for (const listener of onLoad) listener();
    await vi.advanceTimersByTimeAsync(0);
    expect(umami.track).toHaveBeenCalledWith("recurring-donation:created", {
      amount: 20,
    });
    expect(isDone()).toBe(true);
  });

  it("doesn't wait for a Plausible that was blocked", async () => {
    stubBrowser({ loaded: true, scripts: false });
    window.umami = umami;
    const isDone = settled(
      trackBeforeLeaving("recurring-donation:created", { amount: 20 }),
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(isDone()).toBe(true);
  });
});

describe("trackPageview", () => {
  it("counts the page in Plausible without its query string", () => {
    trackPageview();

    expect(plausible.mock.calls).toEqual([["pageview", { u: COUNTED_AS }]]);
  });
});

describe("analyticsUrl", () => {
  it.each([
    [
      "https://example.org/kui-rikas-sa-oled?income=4500&adults=2",
      "https://example.org/kui-rikas-sa-oled",
    ],
    [
      "https://example.org/?utm_source=a&utm_campaign=b&ref=c&x=1",
      "https://example.org/?utm_source=a&utm_campaign=b&ref=c",
    ],
    ["https://example.org/kkk#tulumaks", "https://example.org/kkk"],
    ["https://example.org/en", "https://example.org/en"],
  ])("counts %s as %s", (href, counted) => {
    expect(analyticsUrl(href)).toBe(counted);
  });
});
