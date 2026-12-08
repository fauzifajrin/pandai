CREATE TYPE "public"."billing_cycle" AS ENUM('monthly', 'yearly');--> statement-breakpoint
CREATE TYPE "public"."plan_key" AS ENUM('starter', 'pro', 'bisnis');--> statement-breakpoint
CREATE TYPE "public"."subscription_invoice_status" AS ENUM('open', 'paid', 'void');--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE IF NOT EXISTS 'billing_due';--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE IF NOT EXISTS 'billing_read_only';--> statement-breakpoint
CREATE SEQUENCE "public"."subscription_invoice_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "subscription_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"number" text DEFAULT ('FBK-' || to_char(now() at time zone 'Asia/Jakarta', 'YYYYMM') || '-' || lpad(nextval('subscription_invoice_seq')::text, 5, '0')) NOT NULL,
	"plan" "plan_key" NOT NULL,
	"cycle" "billing_cycle" NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"subtotal" numeric(15, 2) NOT NULL,
	"credit" numeric(15, 2) DEFAULT '0' NOT NULL,
	"ppn" numeric(15, 2) NOT NULL,
	"total" numeric(15, 2) NOT NULL,
	"due_date" date NOT NULL,
	"status" "subscription_invoice_status" DEFAULT 'open' NOT NULL,
	"paid_at" timestamp with time zone,
	"paid_via" text,
	"gateway" text,
	"gateway_id" text,
	"payment_url" text,
	"payment_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_invoices_number_uq" UNIQUE("number"),
	CONSTRAINT "subscription_invoices_gateway_uq" UNIQUE("gateway","gateway_id")
);
--> statement-breakpoint
ALTER TABLE "subscription_invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"plan" "plan_key" DEFAULT 'pro' NOT NULL,
	"cycle" "billing_cycle" DEFAULT 'monthly' NOT NULL,
	"trial_ends_on" date NOT NULL,
	"paid_through" date,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"last_reminder" text,
	"suspended_at" timestamp with time zone,
	"suspend_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subscription_invoices_tenant_idx" ON "subscription_invoices" USING btree ("tenant_id","status","period_end");--> statement-breakpoint
CREATE POLICY "subscription_invoices_tenant_isolation" ON "subscription_invoices" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "subscriptions_tenant_isolation" ON "subscriptions" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));