-- For a while the statement import filed a standing-order payment under the
-- donor's newest standing order of the same amount, and split it that way,
-- rather than under their newest one. A payment not yet passed on to the
-- organizations is filed again as the import now does it: under the newest
-- standing order dated on or before its bank line's day (with a day of
-- grace), split as that one is, resized to the payment's amount.
CREATE TEMP TABLE "refile" AS
SELECT d."id" AS "donation_id",
	d."amount",
	r."id" AS "template_id",
	r."amount" AS "template_amount",
	r."company_name",
	r."company_code",
	r."bank",
	r."locale"
FROM "donations" AS d
JOIN "bank_transactions" AS bt ON bt."archiving_code" = d."transaction_id"
JOIN LATERAL (
	SELECT * FROM "recurring_donations" AS t
	WHERE t."donor_id" = d."donor_id"
		AND t."datetime" <= bt."date" + interval '1 day'
	ORDER BY t."datetime" DESC, t."id" DESC
	LIMIT 1
) AS r ON true
WHERE d."transaction_match_source" = 'recurring-import'
	AND d."donation_transfer_id" IS NULL
	AND d."recurring_donation_id" IS DISTINCT FROM r."id"
	AND EXISTS (
		SELECT 1 FROM "organization_recurring_donations" AS o
		WHERE o."recurring_donation_id" = r."id"
	);
--> statement-breakpoint
UPDATE "donations" AS d
SET "recurring_donation_id" = f."template_id",
	"company_name" = f."company_name",
	"company_code" = f."company_code",
	"payment_method" = f."bank",
	"locale" = f."locale",
	"updated_at" = (now() AT TIME ZONE 'utc')
FROM "refile" AS f
WHERE d."id" = f."donation_id";
--> statement-breakpoint
DELETE FROM "organization_donations" AS o
USING "refile" AS f
WHERE o."donation_id" = f."donation_id";
--> statement-breakpoint
-- Each share rounded, and the cents that leaves over or short put one each
-- on the last shares, as the import's resizing does.
WITH "scaled" AS (
	SELECT f."donation_id",
		o."id" AS "split_id",
		o."organization_internal_id",
		round(o."amount"::numeric * f."amount" / f."template_amount")::integer AS "amount",
		f."amount" AS "total"
	FROM "refile" AS f
	JOIN "organization_recurring_donations" AS o ON o."recurring_donation_id" = f."template_id"
),
"ranked" AS (
	SELECT s.*,
		s."total" - sum(s."amount") OVER (PARTITION BY s."donation_id") AS "leftover",
		row_number() OVER (PARTITION BY s."donation_id" ORDER BY s."split_id" DESC) AS "from_end"
	FROM "scaled" AS s
)
INSERT INTO "organization_donations" ("donation_id", "organization_internal_id", "amount")
SELECT "donation_id",
	"organization_internal_id",
	"amount" + CASE WHEN "from_end" <= abs("leftover") THEN sign("leftover")::integer ELSE 0 END
FROM "ranked"
ORDER BY "donation_id", "split_id";
--> statement-breakpoint
DROP TABLE "refile";
