CREATE TYPE "public"."document_language" AS ENUM('en', 'id');--> statement-breakpoint
CREATE TYPE "public"."document_template" AS ENUM('klasik', 'simple');--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "document_template" "document_template" DEFAULT 'klasik' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "document_color" text DEFAULT '#111827' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "document_language" "document_language" DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_document_color" CHECK ("tenant_settings"."document_color" ~ '^#[0-9a-f]{6}$');