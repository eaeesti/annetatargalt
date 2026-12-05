CREATE TABLE "gifts" (
	"id" serial PRIMARY KEY NOT NULL,
	"donation_id" integer NOT NULL,
	"delivery" varchar(8) NOT NULL,
	"recipient_name" varchar(128) NOT NULL,
	"sender_name" varchar(128) NOT NULL,
	"recipient_email" varchar(256),
	"recipient_phone" varchar(32),
	"message" text,
	"wrapper" varchar(32),
	"locale" varchar(8) DEFAULT 'et' NOT NULL,
	"send_at" timestamp NOT NULL,
	"chooser" varchar(16) NOT NULL,
	"sending_at" timestamp,
	"sent_at" timestamp,
	"attempts" integer DEFAULT 0 NOT NULL,
	"failed_at" timestamp,
	"error" text,
	"choose_by" timestamp,
	"reminded_at" timestamp,
	"chosen_at" timestamp,
	"chosen_by" varchar(16),
	"called_at" timestamp,
	"created_at" timestamp DEFAULT (now() at time zone 'utc') NOT NULL,
	"updated_at" timestamp DEFAULT (now() at time zone 'utc') NOT NULL,
	CONSTRAINT "gifts_donation_id_unique" UNIQUE("donation_id")
);
--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gifts_send_at_idx" ON "gifts" USING btree ("send_at");