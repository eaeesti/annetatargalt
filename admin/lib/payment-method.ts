/** What Montonio calls the methods that aren't a bank link */
const CARD_METHODS = new Map([
  ["cardPayments", "Card"],
  ["applePay", "Apple Pay"],
  ["googlePay", "Google Pay"],
]);

/**
 * How a donation was paid: by card, from a bank account, or by a standing
 * order, with the bank where it's known. Null when nothing says, as for most
 * paid with Montonio before its renamed fields were read.
 *
 * A donation keeps a bank's name, a card method in Montonio's words, or for a
 * bank link with no bank named, "paymentInitiation".
 */
export function paidBy(donation: {
  paymentMethod: string | null;
  recurringDonationId: number | null;
}): string | null {
  const method = donation.paymentMethod || null;
  if (donation.recurringDonationId) {
    return method ? `Standing order (${method})` : "Standing order";
  }
  if (!method) return null;
  const card = CARD_METHODS.get(method);
  if (card) return card;
  return method === "paymentInitiation" ? "Bank" : `Bank (${method})`;
}
