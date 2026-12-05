import { expect, test } from "@playwright/test";
import { donate } from "../../helpers/api.ts";
import { uniqueEmail, waitForEmail } from "../../helpers/fakes.ts";
import { daytimeInTallinn } from "../../helpers/tallinn.ts";
import { TEAM_EMAIL } from "../../stack/config.ts";

/** Today in Tallinn, as the gift form writes a day: "2026-12-24". */
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Tallinn" }).format(
    new Date(),
  );

test("a gift by phone is on the list of calls until it's made", async ({
  page,
}) => {
  const recipient = `Helin ${Date.now()}`;
  await donate({
    firstName: "Kalle",
    lastName: "Kõne",
    email: uniqueEmail(),
    amount: 20,
    gift: {
      delivery: "call",
      recipientName: recipient,
      senderName: "Kalle",
      recipientPhone: "+372 5123 4567",
      message: "Palju õnne!",
      sendDate: today(),
      locale: "et",
    },
  });

  // In the daytime, the team is told that its day has come
  if (daytimeInTallinn()) {
    const notice = await waitForEmail(TEAM_EMAIL, "Calls to make today");
    expect(notice.text).toContain("Calls page");
    expect(notice.text).not.toContain(recipient);
  }

  await page.goto("/calls");
  const card = page.locator("div[data-slot='card']", { hasText: recipient });
  await expect(card).toContainText("+37251234567");
  await expect(card).toContainText("Palju õnne!");
  await expect(card).toContainText("Today");

  await card.getByRole("button", { name: "Called" }).click();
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
