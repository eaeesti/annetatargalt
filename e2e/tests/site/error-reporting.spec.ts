import { expect, test } from "@playwright/test";
import { errorReports } from "../../helpers/fakes.ts";
import { MONTONIO, URLS } from "../../stack/config.ts";
import { signJwt } from "../../stack/jwt.ts";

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

test("a backend error reaches the error service as its type and stack, with nothing from the request", async ({
  request,
}) => {
  // Signed with a key that isn't ours: reported, as a mismatched key can be
  // our own keys' mistake
  const before = (await errorReports()).length;
  const token = signJwt(
    {
      accessKey: MONTONIO.publicKey,
      merchant_reference: "AT secret-reference-812",
      paymentStatus: "PAID",
      customer_iban: "EE382200221020145685",
    },
    "not-our-key-that-is-long-enough-too",
  );
  const answer = await request.get(
    `${URLS.backend}/api/decode?${new URLSearchParams({ "order-token": token })}`,
  );
  expect(answer.status()).toBe(400);

  const ours = async () =>
    (await errorReports())
      .slice(before)
      .filter(
        ({ project, envelope }) =>
          project === "1" && envelope.includes("JsonWebTokenError"),
      );
  await expect.poll(async () => (await ours()).length).toBeGreaterThan(0);

  for (const { envelope } of await ours()) {
    for (const secret of [
      token,
      token.split(".")[1] ?? token,
      "secret-reference-812",
      "EE382200221020145685",
    ]) {
      expect(envelope).not.toContain(secret);
    }
    // Nor its message, which the library's code around the frame may say
    expect(envelope).not.toMatch(/"value":"invalid signature"/);
  }
});
