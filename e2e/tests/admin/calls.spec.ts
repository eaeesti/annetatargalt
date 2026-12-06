import { expect, test } from "@playwright/test";
import { donate } from "../../helpers/api.ts";
import { giftField, giftOf } from "../../helpers/db.ts";
import { uniqueEmail, waitForEmail } from "../../helpers/fakes.ts";
import { clickToOpen } from "../../helpers/page.ts";
import {
  callsTodayInTallinn,
  daytimeInTallinn,
  tallinnDay,
} from "../../helpers/tallinn.ts";
import { TEAM_EMAIL } from "../../stack/config.ts";

test("a gift by phone is on the list of calls until it's made", async ({
  page,
}) => {
  const recipient = `Helin ${Date.now()}`;
  // For today, until it's too late in the day for a call
  const today = callsTodayInTallinn();
  const donor = uniqueEmail();
  await donate({
    firstName: "Kalle",
    lastName: "Kõne",
    email: donor,
    amount: 20,
    gift: {
      delivery: "call",
      recipientName: recipient,
      senderName: "Kalle",
      recipientPhone: "+372 5123 4567",
      message: "Palju õnne!",
      sendDate: tallinnDay(today ? 0 : 1),
      locale: "et",
    },
  });

  // In the daytime, the team is told that its day has come: of this call
  // too, as a notice says no names, and another test's may come first
  if (today && daytimeInTallinn()) {
    const giftId = giftOf(donor);
    await expect
      .poll(() => giftField(giftId, "notified_at"), { timeout: 10_000 })
      .not.toBe("");
    const notice = await waitForEmail(TEAM_EMAIL, "Calls to make today");
    expect(notice.text).toContain("Calls page");
    expect(notice.text).not.toContain(recipient);
  }

  await page.goto("/calls");
  const card = page.locator("div[data-slot='card']", { hasText: recipient });
  await expect(card).toContainText("+37251234567");
  await expect(card).toContainText("Palju õnne!");
  if (today) await expect(card).toContainText("Today");

  // Asked first, as the number goes with it
  const confirm = page.getByRole("alertdialog");
  await clickToOpen(card.getByRole("button", { name: "Called" }), confirm);
  await confirm.getByRole("button", { name: "Called" }).click();
  await expect(page.getByText(recipient)).toBeHidden();
});

test("a gift's donation says who it's for, and how far it's got", async ({
  page,
}) => {
  const recipient = `Saaja ${Date.now()}`;
  const id = await donate({
    firstName: "Kingi",
    lastName: "Tegija",
    email: uniqueEmail(),
    amount: 20,
    gift: {
      delivery: "email",
      recipientName: recipient,
      senderName: "Kingi",
      recipientEmail: uniqueEmail("friend"),
      wrapper: "frost",
      locale: "en",
      sendNow: true,
      chooser: "donor",
    },
  });

  await page.goto(`/donations/${id}`);
  await expect(page.getByRole("heading", { name: "Gift" })).toBeVisible();
  await expect(page.getByText(recipient)).toBeVisible();
  await expect(page.getByText("Email, in English")).toBeVisible();
  await expect(page.getByText("The donor chose")).toBeVisible();
  // Sent as soon as it was paid
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/^Sent /)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
});
