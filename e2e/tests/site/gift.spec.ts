import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  fillDetails,
  form,
  payAtBank,
  shareOf,
} from "../../helpers/donation.ts";
import {
  chooseByTomorrow,
  doneLongAgo,
  dueNow,
  giftField,
  giftOf,
  newsletterOf,
  outOfTime,
  splitOf,
} from "../../helpers/db.ts";
import { emailsTo, uniqueEmail, waitForEmail } from "../../helpers/fakes.ts";
import { choose } from "../../helpers/page.ts";
import { daytimeInTallinn } from "../../helpers/tallinn.ts";
import { CAUSES, ORGS, TEXT } from "../../stack/content.ts";

/** The gift form's fields and buttons, by the seed's texts. */
const giftForm = (page: Page) => ({
  recipientName: page.getByLabel("Recipient name text", { exact: true }),
  senderName: page.getByLabel("Sender name text", { exact: true }),
  call: page.getByRole("radio", { name: "Call delivery text" }),
  recipientEmail: page.getByLabel("Recipient email text", { exact: true }),
  recipientPhone: page.getByLabel("Recipient phone text", { exact: true }),
  message: page.getByLabel("Message text", { exact: true }),
  later: page.getByRole("radio", { name: "Later text" }),
  date: page.getByLabel("Date text", { exact: true }),
  hour: page.getByLabel("Hour text", { exact: true }),
  donorChooses: page.getByRole("radio", { name: "Donor chooses text" }),
  recipientChooses: page.getByRole("radio", { name: "Recipient chooses text" }),
  next: page.getByRole("button", { name: "Next button text" }),
  donate: page.getByRole("button", { name: /^Donate button text/ }),
});

/** A day some days from today, as Tallinn has it: "2026-12-24". */
function dayAhead(days: number) {
  const day = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Tallinn",
  }).format(day);
}

/** A day as an Estonian email writes it: "6.12.2026", the day unpadded. */
function estonianDay(isoDay: string) {
  const [year, month, day] = isoDay.split("-");
  return `${Number(day)}.${month}.${year}`;
}

/** The link in a gift's email, to its page in the gift's language. */
function linkIn(text: string, locale: "et" | "en") {
  const link = new RegExp(
    `\\S+/api/gift\\?locale=${locale}#gift=[\\w.-]+`,
  ).exec(text)?.[0];
  if (!link) throw new Error(`No link in: ${text}`);
  return link;
}

/** Picks a wrapping paper by its name: its radio is hidden in its swatch. */
async function pickPaper(page: Page, name: string) {
  const paper = page.getByRole("radio", { name });
  await page.locator("label").filter({ has: paper }).click();
  await expect(paper).toBeChecked();
}

/** The first step's names and the recipient's address filled in. */
async function giftByEmail(
  page: Page,
  friend: string,
  recipientName = "Mari",
  senderName = "Jaan",
) {
  const g = giftForm(page);
  await g.recipientName.fill(recipientName);
  await g.senderName.fill(senderName);
  await g.recipientEmail.fill(friend);
}

/**
 * Pays for the form's gift, as the donor: their details, their company's if
 * it's from one, the terms, the bank.
 */
async function payForGift(page: Page, email: string, company = false) {
  const g = giftForm(page);
  const f = form(page);
  await fillDetails(page, { firstName: "Jaan", lastName: "Juur", email });
  if (company) {
    await f.company.check();
    await f.companyName.fill("Näide OÜ");
    await f.companyCode.fill("12345678");
  }
  await f.terms.check();
  await g.donate.click();
  await payAtBank(page);
  // The thank-you page, in the form's language
  await page.waitForURL(/[?&]order-token=/);
}

test.describe("a gift", () => {
  test("is linked to beside the donation form's title", async ({ page }) => {
    await page.goto("/anneta");
    await page.getByRole("link", { name: "Gift link text" }).click();
    await expect(
      page.getByRole("heading", { name: TEXT.giftTitle }),
    ).toBeVisible();
  });

  test("shown off on the front page, and leads to the form", async ({
    page,
  }) => {
    await page.goto("/");
    const showcase = page.locator("section", {
      has: page.getByRole("heading", { name: TEXT.giftShowcaseTitle }),
    });
    // A picture of the email its recipient gets, in words of its own,
    // with the email's own picture of the box
    await expect(showcase.getByText("A gift for you!")).toBeVisible();
    await expect(
      showcase.getByText("A donation was made in your name."),
    ).toBeVisible();
    await expect(showcase.getByText("Open it")).toBeVisible();
    const box = showcase.locator('img[src*="/api/gift/box/"]');
    await expect
      .poll(() =>
        box.evaluate(
          (img) =>
            img instanceof HTMLImageElement &&
            img.complete &&
            img.naturalWidth > 0,
        ),
      )
      .toBe(true);

    await showcase.getByRole("link", { name: "Try the gift form" }).click();
    await expect(
      page.getByRole("heading", { name: TEXT.giftTitle }),
    ).toBeVisible();
  });

  test("by email, opened and chosen for by its recipient", async ({ page }) => {
    const donor = uniqueEmail();
    const friend = uniqueEmail("friend");
    await page.goto("/kingi");
    await expect(
      page.getByRole("heading", { name: TEXT.giftTitle }),
    ).toBeVisible();

    const g = giftForm(page);
    await g.recipientName.fill("Mari");
    await g.senderName.fill("Jaan Juur");
    await g.recipientEmail.fill(friend);
    await g.message.fill("Häid pühi!");
    // The preview is the email the backend makes of it.
    await expect(
      page
        .frameLocator("iframe")
        .getByRole("heading", { name: "Mari, a gift for you" }),
    ).toBeVisible();
    await g.next.click();
    // Who chooses is asked first on the donation's step. Theirs to choose:
    // until they do, the site's split, which the donor may change
    await choose(g.recipientChooses);
    await expect(page.getByText("They have 7 days to choose.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Change split text" }),
    ).toBeVisible();
    await g.next.click();
    await payForGift(page, donor);
    // The thank-you page says when it reaches her, as the receipt does.
    await expect(page.getByText("Mari gets it now.")).toBeVisible();

    // The gift's own receipt, instead of the usual one.
    const receipt = await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(receipt.text).toContain("Mari gets it now.");
    expect(receipt.text).toContain("Mari has 7 days to choose.");
    // Not the split it has until she does, which may not be where it goes
    expect(receipt.text).not.toContain("Where it goes:");
    expect(receipt.html).not.toContain(ORGS.fund.title);
    const subjects = (await emailsTo(donor)).map(({ subject }) => subject);
    expect(subjects).not.toContain(TEXT.confirmationSubject);

    const gift = await waitForEmail(friend, `${TEXT.giftSubject} Jaan Juur`);
    // The message waits for them in the opened gift.
    expect(gift.text).not.toContain("Häid pühi!");
    const link = /\S+\/api\/gift\?locale=et#gift=[\w.-]+/.exec(gift.text)?.[0];
    if (!link) throw new Error(`No link in: ${gift.text}`);

    await page.goto(link);
    await expect(
      page.getByRole("heading", { name: "Mari, you've got a gift" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Open button text" }).click();
    await expect(page.getByText("Häid pühi!")).toBeVisible();
    await choose(
      page.getByRole("checkbox", {
        name: new RegExp(`^${CAUSES.climate.title}`),
      }),
    );
    await page.getByRole("button", { name: "Choose button text" }).click();
    await expect(page.getByText(TEXT.giftChosenTitle)).toBeVisible();

    const chosen = await waitForEmail(donor, TEXT.giftChosenSubject);
    expect(chosen.text).toContain(`${ORGS.climateFund.title}: 30€`);
  });

  test("where it goes if its recipient doesn't choose, set by the donor", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    const friend = uniqueEmail("friend");
    await page.goto("/kingi");
    const g = giftForm(page);
    await g.recipientName.fill("Mari");
    await g.senderName.fill("Jaan");
    await g.recipientEmail.fill(friend);
    await g.next.click();
    await choose(g.recipientChooses);

    // The site's split to start from, changed to the climate alone.
    await page.getByRole("button", { name: "Change split text" }).click();
    await expect.poll(() => shareOf(page, CAUSES.health.title)).toBe("60%");
    await form(page).choice(CAUSES.health.title).uncheck();
    await form(page).support.uncheck();
    await expect.poll(() => shareOf(page, CAUSES.climate.title)).toBe("100%");
    await g.next.click();
    await payForGift(page, donor);

    // Kept with the donation, though the receipt doesn't show it while the
    // recipient may still choose
    const receipt = await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(receipt.text).not.toContain(ORGS.climateFund.title);
    expect(splitOf(donor)).toEqual({ [ORGS.climateFund.internalId]: 3000 });
    await waitForEmail(friend, `${TEXT.giftSubject} Jaan`);
  });

  test("by email on a later day, from a company, where the donor chose", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    const friend = uniqueEmail("friend");
    const day = dayAhead(3);
    await page.goto("/kingi");

    const g = giftForm(page);
    await g.recipientName.fill("Mari");
    await g.senderName.fill("Jaan");
    await g.recipientEmail.fill(friend);
    await choose(g.later);
    await g.date.fill(day);
    await g.hour.selectOption("9");
    await g.next.click();
    // The donor chooses unless they say otherwise.
    await expect(g.donorChooses).toBeChecked();
    await choose(form(page).choice(CAUSES.health.title));
    await g.next.click();
    await payForGift(page, donor, true);
    await expect(
      page.getByText(`Mari gets it on ${estonianDay(day)} at 09:00.`),
    ).toBeVisible();

    const receipt = await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(receipt.text).toContain(
      `Mari gets it on ${estonianDay(day)} at 09:00.`,
    );
    // The donor chose: its split, under its title
    expect(receipt.text).toContain(`Where it goes:\n${ORGS.fund.title}: 30€`);
    expect(receipt.text).toContain("Tax note for Näide OÜ (12345678).");
    // Its day hasn't come.
    expect(await emailsTo(friend)).toHaveLength(0);
  });

  test("by phone asks for a number, and has no paper or choice", async ({
    page,
  }) => {
    await page.goto("/kingi");
    const g = giftForm(page);
    await g.recipientName.fill("Mari");
    await g.senderName.fill("Jaan");
    await choose(g.call);
    await expect(g.recipientEmail).toBeHidden();
    await g.recipientPhone.fill("12");
    await g.recipientPhone.blur();
    await expect(page.getByText("Phone error text")).toBeVisible();
    await g.recipientPhone.fill("+372 5123 4567");
    await expect(g.next).toBeEnabled();
    // The preview is what we'll say.
    await expect(page.getByText("Hello Mari, Jaan gave 30€.")).toBeVisible();
    // Nobody's asked who chooses: the donor does
    await g.next.click();
    await expect(form(page).otherAmount).toBeVisible();
    await expect(g.donorChooses).toBeHidden();
  });
});

test.describe("a gift, every other way", () => {
  test("in English, where the donor chose, on another paper", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    const friend = uniqueEmail("friend");
    await page.goto("/en/gift");
    await expect(
      page.getByRole("heading", { name: TEXT.enGiftTitle }),
    ).toBeVisible();
    const g = giftForm(page);
    await giftByEmail(page, friend, "Mary", "John");
    await g.message.fill("Merry Christmas!");
    await pickPaper(page, "Hearts on brown paper");
    await g.next.click();
    await expect(g.donorChooses).toBeChecked();
    await choose(form(page).choice(CAUSES.climate.enTitle));
    await g.next.click();
    await payForGift(page, donor);

    const receipt = await waitForEmail(
      donor,
      `${TEXT.giftConfirmationSubject} (en)`,
    );
    expect(receipt.text).toContain("Mary gets it now.");
    // The donor chose: where it goes is in the email, with the message,
    // and there's nothing to open
    const gift = await waitForEmail(friend, `${TEXT.giftSubject} John (en)`);
    expect(gift.text).toContain("Merry Christmas!");
    expect(gift.text).toContain(ORGS.climateFund.title);
    expect(gift.text).not.toContain("/api/gift");
    // On the paper chosen: the kraft's brown
    expect(gift.html.toLowerCase()).toContain("#c8a27a");
    // Not asked for, the newsletter doesn't come
    expect(newsletterOf(donor)).toBe(false);
  });

  test("from the Estonian form to someone who reads English", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    const friend = uniqueEmail("friend");
    await page.goto("/kingi");
    const g = giftForm(page);
    await giftByEmail(page, friend, "Mary");
    await choose(page.getByRole("radio", { name: "English" }));
    await g.next.click();
    await choose(g.recipientChooses);
    await g.next.click();
    await payForGift(page, donor);
    // Its split is only where it goes if they don't choose: the thank-you
    // page says they will, instead of showing it
    await expect(page.getByText("Recipient chooses text.")).toBeVisible();
    await expect(page.getByText(ORGS.fund.title)).toBeHidden();

    // The receipt in the donor's language, the gift in the recipient's
    const receipt = await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(receipt.subject).not.toContain("(en)");
    const gift = await waitForEmail(friend, `${TEXT.giftSubject} Jaan (en)`);
    await page.goto(linkIn(gift.text, "en"));
    await expect(
      page.getByRole("heading", { name: "Mary, you've got a gift" }),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/en/your-gift");
    // The tab keeps the link's token, out of the address
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Mary, you've got a gift" }),
    ).toBeVisible();
  });

  test("by phone, paid for: a receipt for the call, and no email", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    const day = dayAhead(2);
    await page.goto("/kingi");
    const g = giftForm(page);
    await g.recipientName.fill("Mari");
    await g.senderName.fill("Jaan");
    await choose(g.call);
    await g.recipientPhone.fill("+372 5123 4567");
    // A call's day is asked for as "when"
    await page.getByLabel("When text", { exact: true }).fill(day);
    await g.next.click();
    await choose(form(page).choice(CAUSES.health.title));
    await g.next.click();
    await payForGift(page, donor);

    const receipt = await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(receipt.text).toContain(`We call Mari on ${estonianDay(day)}.`);
    const id = giftOf(donor);
    expect(giftField(id, "recipient_phone")).toBe("+37251234567");
    expect(giftField(id, "sent_at")).toBe("");
    // Nobody is emailed about a call, so no address is kept for replies
    expect(giftField(id, "reply_to")).toBe("");
  });

  test("on a later day, sent when the day comes", async ({ page }) => {
    const donor = uniqueEmail();
    const friend = uniqueEmail("friend");
    await page.goto("/kingi");
    const g = giftForm(page);
    await giftByEmail(page, friend);
    await choose(g.later);
    await g.date.fill(dayAhead(5));
    await g.hour.selectOption("12");
    await g.next.click();
    await choose(g.recipientChooses);
    await g.next.click();
    await payForGift(page, donor);
    await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(await emailsTo(friend)).toHaveLength(0);

    // Its day comes, and the backend sends it within a second
    dueNow(giftOf(donor));
    const gift = await waitForEmail(friend, `${TEXT.giftSubject} Jaan`);
    expect(linkIn(gift.text, "et")).toContain("#gift=");
  });

  test("its recipient reminded, then out of time: it goes the default way", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    const friend = uniqueEmail("friend");
    await page.goto("/kingi");
    const g = giftForm(page);
    await giftByEmail(page, friend);
    await g.next.click();
    await choose(g.recipientChooses);
    await g.next.click();
    await payForGift(page, donor);
    const gift = await waitForEmail(friend, `${TEXT.giftSubject} Jaan`);
    const id = giftOf(donor);
    // Marked sent once the mail server has it: only then can days pass
    await expect.poll(() => giftField(id, "sent_at")).not.toBe("");

    // Reminders go out, and a gift out of time is settled with its donor
    // told, only in the daytime, in Tallinn
    if (daytimeInTallinn()) {
      chooseByTomorrow(id);
      const reminder = await waitForEmail(friend, TEXT.giftReminderSubject);
      expect(reminder.text).toContain("Choose by");
      // Nothing more goes to them: their address is forgotten
      await expect.poll(() => giftField(id, "recipient_email")).toBe("");

      outOfTime(id);
      const defaulted = await waitForEmail(donor, TEXT.giftDefaultedSubject);
      expect(defaulted.text).toContain(`${ORGS.fund.title}: 18€`);
      // Its page says where it went, with nothing left to choose
      await page.goto(linkIn(gift.text, "et"));
      await page.getByRole("button", { name: "Open button text" }).click();
      await expect(page.getByText("Settled title")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Choose button text" }),
      ).toBeHidden();
    }

    // Two weeks on, its names and message are deleted, and its page too
    doneLongAgo(id);
    await expect.poll(() => giftField(id, "forgotten_at")).not.toBe("");
    expect(giftField(id, "recipient_name")).toBe("");
    await page.goto(linkIn(gift.text, "et"));
    await expect(page.getByText("Gone text")).toBeVisible();
  });

  test("a link that isn't a gift's says so", async ({ page }) => {
    await page.goto("/sinu-kingitus#gift=1.AAAAAAAAAAAAAAAAAAAAAA");
    await expect(page.getByText("Invalid link text")).toBeVisible();
  });

  test("says what's still missing, and keeps to its limits", async ({
    page,
  }) => {
    await page.goto("/kingi");
    const g = giftForm(page);
    await expect(g.next).toBeDisabled();
    await expect(
      page.getByText(
        "Still needed: Recipient name text, Sender name text, Recipient email text.",
      ),
    ).toBeVisible();
    await giftByEmail(page, uniqueEmail("friend"));
    await expect(g.next).toBeEnabled();

    // A day that's gone, or too far ahead
    await choose(g.later);
    await g.date.fill("2020-01-01");
    await expect(page.getByText("Date error text")).toBeVisible();
    await expect(g.next).toBeDisabled();
    await g.date.fill(dayAhead(40));
    await expect(page.getByText("Date error text")).toBeVisible();
    await g.date.fill(dayAhead(2));
    await expect(page.getByText("Date error text")).toBeHidden();

    // A message long enough for an email is too long for a call
    await g.message.fill("x".repeat(300));
    await choose(g.call);
    await g.recipientPhone.fill("+372 5123 4567");
    await expect(page.getByText("300/200")).toBeVisible();
    await expect(g.next).toBeDisabled();
    await g.message.fill("Häid pühi!");
    await expect(g.next).toBeEnabled();
    await g.next.click();

    // At least the smallest gift
    const f = form(page);
    await choose(f.otherAmount);
    await f.otherAmountInput.fill("4");
    await expect(page.getByText("At least 5€.")).toBeVisible();
    await expect(g.next).toBeDisabled();
    await f.otherAmountInput.fill("5");
    await choose(f.choice(CAUSES.health.title));
    await expect(g.next).toBeEnabled();
  });

  test("goes back a step with the browser's Back, keeping what's typed", async ({
    page,
  }) => {
    await page.goto("/kingi");
    const g = giftForm(page);
    await giftByEmail(page, uniqueEmail("friend"));
    await g.next.click();
    await expect(form(page).otherAmount).toBeVisible();
    await page.goBack();
    await expect(g.recipientName).toHaveValue("Mari");
    await page.goForward();
    await expect(form(page).otherAmount).toBeVisible();
  });

  test("left at the bank unpaid, goes back to its form as it was, saying not to pay twice", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    await page.goto("/kingi");
    const g = giftForm(page);
    const f = form(page);
    await giftByEmail(page, uniqueEmail("friend"));
    await g.next.click();
    await choose(f.choice(CAUSES.health.title));
    await g.next.click();
    await fillDetails(page, {
      firstName: "Jaan",
      lastName: "Juur",
      email: donor,
    });
    await f.terms.check();
    await g.donate.click();
    // As Montonio has it: PENDING, which the thank-you page asks about a
    // few more times before going back
    await payAtBank(page, "leave");

    await page.waitForURL((url) => url.pathname === "/kingi", {
      timeout: 30_000,
    });
    await expect(page.getByText("Payment pending text")).toBeVisible();
    await expect(f.firstName).toHaveValue("Jaan");
    await expect(f.terms).not.toBeChecked();
    // Its first step too, by the form's Back: the browser's goes to the bank
    await f.back.click();
    await f.back.click();
    await expect(g.recipientName).toHaveValue("Mari");
    expect(await emailsTo(donor)).toHaveLength(0);
  });

  test("reloaded on a step, stays on it, and Back and Forward still work", async ({
    page,
  }) => {
    await page.goto("/kingi");
    const g = giftForm(page);
    await giftByEmail(page, uniqueEmail("friend"));
    await g.next.click();
    await expect(form(page).otherAmount).toBeVisible();
    await page.reload();
    await expect(form(page).otherAmount).toBeVisible();
    await page.goBack();
    await expect(g.recipientName).toHaveValue("Mari");
    await page.goForward();
    await expect(form(page).otherAmount).toBeVisible();
  });

  test("keeps what's typed on Back after Skip to content", async ({ page }) => {
    await page.goto("/kingi");
    const skip = page.getByRole("link", { name: "Liigu sisu juurde" });
    await skip.focus();
    await skip.press("Enter");
    const g = giftForm(page);
    await giftByEmail(page, uniqueEmail("friend"));
    await g.next.click();
    await expect(form(page).otherAmount).toBeVisible();
    await page.goBack();
    await expect(g.recipientName).toHaveValue("Mari");
  });

  test("paid by card, the donor asking for the newsletter", async ({
    page,
  }) => {
    const donor = uniqueEmail();
    await page.goto("/kingi");
    const g = giftForm(page);
    const f = form(page);
    await giftByEmail(page, uniqueEmail("friend"));
    await g.next.click();
    await choose(f.choice(CAUSES.climate.title));
    await g.next.click();
    await fillDetails(page, {
      firstName: "Jaan",
      lastName: "Juur",
      email: donor,
    });
    await f.card.check();
    await f.newsletter.check();
    await f.terms.check();
    await g.donate.click();
    await payAtBank(page);
    await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(newsletterOf(donor)).toBe(true);
  });

  test("every paper can be chosen, and the email is drawn on it", async ({
    page,
  }) => {
    await page.goto("/kingi");
    // By their names in the page's language
    for (const paper of [
      "Kuused",
      "Härmatis",
      "Roheline",
      "Konfetid",
      "Südamed pruunil paberil",
      "Valged täpid punasel",
    ]) {
      await pickPaper(page, paper);
    }
    const preview = page.frameLocator("iframe");
    // Its heading: the same words are hidden at its top too, for inboxes
    await expect(
      preview.getByRole("heading", { name: ", a gift for you" }),
    ).toBeVisible();
    // Switched in the email at once, without asking the backend again
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/gift/preview"))
        asked.push(request.url());
    });
    await pickPaper(page, "Südamed pruunil paberil");
    await expect(
      preview.locator('[data-preview="box"] td[bgcolor="#c8a27a"]').first(),
    ).toBeVisible();
    // Past the time it waits before asking, had the switch asked
    await page.waitForTimeout(600);
    expect(asked).toEqual([]);
    // The box, one picture the site draws: there, not refused for a
    // drawing or a paper the site doesn't have
    const box = preview.locator('img[src*="/api/gift/box/"]');
    await expect(box).toHaveCount(1);
    await expect
      .poll(() =>
        box.evaluate(
          (img) =>
            img instanceof HTMLImageElement &&
            img.complete &&
            img.naturalWidth > 0,
        ),
      )
      .toBe(true);
  });
});

test.describe("a gift from a browser far from Tallinn", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("is set to Tallinn's day and hour", async ({ page }) => {
    const donor = uniqueEmail();
    const day = dayAhead(3);
    await page.goto("/kingi");
    const g = giftForm(page);
    await giftByEmail(page, uniqueEmail("friend"));
    await choose(g.later);
    // Today is Tallinn's
    await expect(g.date).toHaveAttribute("min", dayAhead(0));
    await g.date.fill(day);
    await g.hour.selectOption("9");
    await g.next.click();
    await choose(form(page).choice(CAUSES.health.title));
    await g.next.click();
    await payForGift(page, donor);

    const receipt = await waitForEmail(donor, TEXT.giftConfirmationSubject);
    expect(receipt.text).toContain(
      `Mari gets it on ${estonianDay(day)} at 09:00.`,
    );
  });
});
