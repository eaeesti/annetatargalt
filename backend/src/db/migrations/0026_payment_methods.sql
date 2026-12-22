-- Montonio renamed the fields that say how an order was paid, and the paid
-- one-time donations since then kept nothing. Their bank lines tell most of
-- them apart: a card payment came in a card payout, a bank link from the
-- donor's own account. The rest stay unknown.
UPDATE "donations" AS d
SET "payment_method" = CASE bt."category"
		WHEN 'card-payout' THEN 'cardPayments'
		ELSE 'paymentInitiation'
	END
FROM "bank_transactions" AS bt
WHERE bt."archiving_code" = d."transaction_id"
	AND bt."category" IN ('card-payout', 'donation')
	AND d."recurring_donation_id" IS NULL
	AND d."finalized"
	AND coalesce(d."payment_method", '') = '';
