CREATE TYPE "public"."customer_tax_id_kind" AS ENUM('npwp', 'nik', 'passport', 'other');--> statement-breakpoint
CREATE TYPE "public"."vat_collector" AS ENUM('treasurer', 'other');--> statement-breakpoint
CREATE TYPE "public"."coretax_item_kind" AS ENUM('goods', 'services');--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'tax_invoice_due';--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "tax_id_kind" "customer_tax_id_kind" DEFAULT 'npwp' NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "nitku" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "vat_collector" "vat_collector";--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "tax_exported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "nitku" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "coretax_item_kind" "coretax_item_kind" DEFAULT 'goods' NOT NULL;