ALTER TABLE "gifts" ADD COLUMN "reply_to" varchar(256);--> statement-breakpoint
ALTER TABLE "gifts" ADD COLUMN "retry_at" timestamp;