import { describe, it, expect, beforeEach, afterEach } from "vitest";
import jwt from "jsonwebtoken";
import montonio, { donationIdOf, paymentOf } from "../montonio";
import { IBAN_LENGTH, PAYMENT_METHOD_LENGTH } from "../../db/schema";

const SECRET = "test-secret";
const ACCESS_KEY = "test-access-key";

const sign = (payload: object) =>
  jwt.sign(payload, SECRET, { algorithm: "HS256" });

describe("decodeOrderToken", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.MONTONIO_PRIVATE = SECRET;
    process.env.MONTONIO_PUBLIC = ACCESS_KEY;
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it("accepts a paid card payment, which has no IBAN", () => {
    const decoded = montonio.decodeOrderToken(
      sign({
        accessKey: ACCESS_KEY,
        paymentStatus: "PAID",
        merchantReference: "Anneta Targalt 12",
        paymentMethod: "cardPayments",
        paymentProviderName: null,
        senderIban: null,
      }),
    );
    expect(decoded.paymentStatus).toBe("PAID");
    expect(decoded.merchantReference).toBe("Anneta Targalt 12");
    expect(decoded.senderIban).toBeNull();
  });

  it("accepts a token that leaves the optional fields out", () => {
    const decoded = montonio.decodeOrderToken(sign({ accessKey: ACCESS_KEY }));
    expect(decoded.accessKey).toBe(ACCESS_KEY);
  });

  it("refuses a token made for another store", () => {
    expect(() =>
      montonio.decodeOrderToken(sign({ accessKey: "someone-else" })),
    ).toThrow("Invalid public key");
  });

  it("refuses a token whose reference isn't text", () => {
    expect(() =>
      montonio.decodeOrderToken(
        sign({ accessKey: ACCESS_KEY, merchantReference: { id: 12 } }),
      ),
    ).toThrow("Invalid order token");
  });

  it("refuses a token signed with another secret", () => {
    const forged = jwt.sign({ accessKey: ACCESS_KEY }, "other-secret", {
      algorithm: "HS256",
    });
    expect(() => montonio.decodeOrderToken(forged)).toThrow();
  });
});

describe("donationIdOf", () => {
  it("is the last word of the order's reference", () => {
    expect(
      donationIdOf({ accessKey: "k", merchantReference: "Anneta Targalt 12" }),
    ).toBe(12);
  });

  it("reads the reference's old name while Montonio still sends it", () => {
    expect(
      donationIdOf({ accessKey: "k", merchant_reference: "Anneta Targalt 12" }),
    ).toBe(12);
  });

  it("is null for a reference that doesn't end in a number, or none", () => {
    expect(
      donationIdOf({ accessKey: "k", merchantReference: "Anneta Targalt" }),
    ).toBeNull();
    expect(donationIdOf({ accessKey: "k" })).toBeNull();
  });
});

describe("paymentOf", () => {
  it("is a bank link's bank and the payer's account", () => {
    expect(
      paymentOf({
        accessKey: "k",
        paymentMethod: "paymentInitiation",
        paymentProviderName: "Some Bank",
        senderIban: "EE382200221020145685",
      }),
    ).toEqual({ iban: "EE382200221020145685", paymentMethod: "Some Bank" });
  });

  it("is a bank link, even when Montonio doesn't name the bank", () => {
    expect(
      paymentOf({ accessKey: "k", paymentMethod: "paymentInitiation" }),
    ).toEqual({ iban: null, paymentMethod: "paymentInitiation" });
  });

  it("is a card's method, whatever Montonio names as its provider", () => {
    expect(
      paymentOf({
        accessKey: "k",
        paymentMethod: "applePay",
        paymentProviderName: "Some Card Network",
        senderIban: null,
      }),
    ).toEqual({ iban: null, paymentMethod: "applePay" });
  });

  it("keeps an IBAN its bank wrote in groups, without the spaces", () => {
    expect(
      paymentOf({
        accessKey: "k",
        paymentMethod: "paymentInitiation",
        senderIban: "EE38 2200 2210 2014 5685",
      }).iban,
    ).toBe("EE382200221020145685");
  });

  it("leaves out what doesn't fit its column, so the donation is still finalized", () => {
    const tooLong = (length: number) => "X".repeat(length + 1);
    expect(
      paymentOf({
        accessKey: "k",
        paymentMethod: "paymentInitiation",
        paymentProviderName: tooLong(PAYMENT_METHOD_LENGTH),
        senderIban: tooLong(IBAN_LENGTH),
      }),
    ).toEqual({ iban: null, paymentMethod: "paymentInitiation" });
    expect(
      paymentOf({
        accessKey: "k",
        paymentMethod: tooLong(PAYMENT_METHOD_LENGTH),
      }).paymentMethod,
    ).toBeNull();
  });

  it("is nothing when the token doesn't say", () => {
    expect(paymentOf({ accessKey: "k" })).toEqual({
      iban: null,
      paymentMethod: null,
    });
  });
});

describe("isSendersMistake", () => {
  it("is a token that's expired, not yet valid, or not a token", () => {
    for (const error of [
      new jwt.TokenExpiredError("jwt expired", new Date()),
      new jwt.NotBeforeError("jwt not active", new Date()),
      new jwt.JsonWebTokenError("jwt malformed"),
      new jwt.JsonWebTokenError("invalid token"),
      new jwt.JsonWebTokenError("jwt signature is required"),
      new jwt.JsonWebTokenError("invalid algorithm"),
      new SyntaxError("Unexpected token"),
    ]) {
      expect(montonio.isSendersMistake(error), error.message).toBe(true);
    }
  });

  it("isn't a signature, key or algorithm that doesn't match, which can be our keys' mistake", () => {
    for (const error of [
      new jwt.JsonWebTokenError("invalid signature"),
      new jwt.JsonWebTokenError("secretOrPublicKey must have a value"),
      new Error("Invalid public key"),
    ]) {
      expect(montonio.isSendersMistake(error), error.message).toBe(false);
    }
  });
});
