import { expect, test } from "@playwright/test";
import { errorReports } from "../../helpers/fakes.ts";

test("a browser's error reaches the error service without the page's token, an address or an ID code", async ({
  page,
}) => {
  // A page opened as the thank-you page is, with a token in its address
  await page.goto("/kkk?order-token=secret-order-token#token=secret-fragment");
  const marker = `marker-${Date.now()}`;
  const ours = async () =>
    (await errorReports()).filter(
      ({ project, envelope }) => project === "2" && envelope.includes(marker),
    );

  // The reporting starts once the page has loaded, so thrown until it's on
  await expect(async () => {
    await page.evaluate(
      (text) =>
        setTimeout(() => {
          throw new Error(text);
        }),
      `${marker} for donor@example.com, ID 49001010000\nparams: Jaan,Tamm`,
    );
    expect(await ours()).not.toHaveLength(0);
  }).toPass({ timeout: 20_000 });

  for (const { envelope } of await ours()) {
    expect(envelope).toContain(`${marker} for [email], ID [id code]`);
    for (const secret of [
      "secret-order-token",
      "secret-fragment",
      "donor@example.com",
      "49001010000",
      "Tamm",
    ]) {
      expect(envelope).not.toContain(secret);
    }
  }
});
