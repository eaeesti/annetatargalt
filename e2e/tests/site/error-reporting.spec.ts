import { expect, test } from "@playwright/test";
import { errorReports } from "../../helpers/fakes.ts";

test("a browser's error reaches the error service as its type and stack, with nothing it said and no token from the page's address", async ({
  page,
}) => {
  // A page opened as the thank-you page is, with a token in its address
  await page.goto("/kkk?order-token=secret-order-token#token=secret-fragment");
  // Found by its type: nothing else it says arrives
  const type = `E2EReportingCheck${Date.now()}`;
  const ours = async () =>
    (await errorReports()).filter(
      ({ project, envelope }) => project === "2" && envelope.includes(type),
    );

  // The reporting starts once the page has loaded, so thrown until it's on
  await expect(async () => {
    await page.evaluate(
      ({ name, message }) =>
        setTimeout(() => {
          const error = new Error(message);
          error.name = name;
          throw error;
        }),
      {
        name: type,
        message: "Failed for Jaan Tamm, donor@example.com, 49001010000",
      },
    );
    expect(await ours()).not.toHaveLength(0);
  }).toPass({ timeout: 20_000 });

  for (const { envelope } of await ours()) {
    for (const secret of [
      "secret-order-token",
      "secret-fragment",
      "Jaan",
      "donor@example.com",
      "49001010000",
    ]) {
      expect(envelope).not.toContain(secret);
    }
  }
});
