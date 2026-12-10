ALTER TABLE "cash_accounts" ADD COLUMN "account_code" text;--> statement-breakpoint
ALTER TABLE "cash_categories" ADD COLUMN "account_code" text;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "ledger_codes" jsonb DEFAULT '{}'::jsonb NOT NULL;