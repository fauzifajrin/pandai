ALTER TABLE "quote_links" ADD COLUMN "last_emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quote_links" ADD COLUMN "last_emailed_to" text;