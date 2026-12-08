ALTER TABLE "tenant_settings" ADD COLUMN "main_job_kind" "job_kind";--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "pkp" boolean;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "onboarding_wa_test_at" timestamp with time zone;