CREATE TYPE "public"."invoice_kind" AS ENUM('term', 'retention', 'regular');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('draft', 'sent', 'partial', 'paid', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."withholding_kind" AS ENUM('none', 'pph23', 'pph4_2');--> statement-breakpoint
CREATE TYPE "public"."construction_qualification" AS ENUM('small', 'medium_large', 'uncertified');--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'invoice_due_soon';--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'invoice_overdue';--> statement-breakpoint
CREATE TABLE "invoice_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"invoice_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"description" text NOT NULL,
	"details" text,
	"qty" numeric(14, 3) NOT NULL,
	"unit" text NOT NULL,
	"unit_price" numeric(15, 2) NOT NULL,
	"discount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"amount" numeric(15, 2) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invoice_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"invoice_id" uuid NOT NULL,
	"receipt_number" text NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"withholding_kind" "withholding_kind" DEFAULT 'none' NOT NULL,
	"withholding_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
	"withholding_base" numeric(15, 2) DEFAULT '0' NOT NULL,
	"withholding_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"withholding_slip_file_id" uuid,
	"account_id" uuid NOT NULL,
	"cash_transaction_id" uuid NOT NULL,
	"reference" text,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_payments_amount_positive" CHECK ("invoice_payments"."amount" > 0),
	CONSTRAINT "invoice_payments_withholding" CHECK ("invoice_payments"."withholding_amount" >= 0 and ("invoice_payments"."withholding_kind" <> 'none' or "invoice_payments"."withholding_amount" = 0))
);
--> statement-breakpoint
ALTER TABLE "invoice_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"number" text NOT NULL,
	"kind" "invoice_kind" NOT NULL,
	"status" "invoice_status" DEFAULT 'draft' NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_snapshot" jsonb NOT NULL,
	"attention" text,
	"subject" text NOT NULL,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"project_id" uuid,
	"term_id" uuid,
	"quote_id" uuid,
	"notes" text,
	"tax_mode" "tax_mode" NOT NULL,
	"tax_rate" numeric(5, 2) NOT NULL,
	"subtotal" numeric(15, 2) NOT NULL,
	"discount" numeric(15, 2) NOT NULL,
	"tax_base" numeric(15, 2) NOT NULL,
	"tax" numeric(15, 2) NOT NULL,
	"total" numeric(15, 2) NOT NULL,
	"retention_percent" numeric(5, 2) DEFAULT '0' NOT NULL,
	"retention" numeric(15, 2) DEFAULT '0' NOT NULL,
	"amount_due" numeric(15, 2) NOT NULL,
	"paid_amount" numeric(15, 2) DEFAULT '0' NOT NULL,
	"tax_invoice_number" text,
	"tax_invoice_date" date,
	"sent_at" timestamp with time zone,
	"paid_at" date,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "invoices_retention_range" CHECK ("invoices"."retention" >= 0 and "invoices"."retention" <= "invoices"."subtotal"),
	CONSTRAINT "invoices_paid_range" CHECK ("invoices"."paid_amount" >= 0 and "invoices"."paid_amount" <= "invoices"."amount_due"),
	CONSTRAINT "invoices_project_kinds" CHECK ("invoices"."kind" = 'regular' or "invoices"."project_id" is not null),
	CONSTRAINT "invoices_due_after_issue" CHECK ("invoices"."due_date" >= "invoices"."issue_date")
);
--> statement-breakpoint
ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tax_rates" (
	"code" text NOT NULL,
	"effective_from" date NOT NULL,
	"rate" numeric(5, 2) NOT NULL,
	"basis" text NOT NULL,
	CONSTRAINT "tax_rates_code_effective_from_pk" PRIMARY KEY("code","effective_from")
);
--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "retention_percent" numeric(5, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "invoice_number_format" text DEFAULT 'INV/{YYYY}/{MM}/{####}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "invoice_number_reset" "number_reset" DEFAULT 'never' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "invoice_due_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "receipt_number_format" text DEFAULT 'KW/{YYYY}/{####}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "receipt_number_reset" "number_reset" DEFAULT 'never' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "construction_qualification" "construction_qualification";--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_tenant_id_uq" UNIQUE("tenant_id","id");--> statement-breakpoint
ALTER TABLE "project_terms" ADD CONSTRAINT "project_terms_tenant_id_uq" UNIQUE("tenant_id","id");--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_fk" FOREIGN KEY ("tenant_id","invoice_id") REFERENCES "public"."invoices"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_invoice_fk" FOREIGN KEY ("tenant_id","invoice_id") REFERENCES "public"."invoices"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_account_fk" FOREIGN KEY ("tenant_id","account_id") REFERENCES "public"."cash_accounts"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_cash_fk" FOREIGN KEY ("tenant_id","cash_transaction_id") REFERENCES "public"."cash_transactions"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD CONSTRAINT "invoice_payments_slip_fk" FOREIGN KEY ("tenant_id","withholding_slip_file_id") REFERENCES "public"."files"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "public"."customers"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_term_fk" FOREIGN KEY ("tenant_id","term_id") REFERENCES "public"."project_terms"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_quote_fk" FOREIGN KEY ("tenant_id","quote_id") REFERENCES "public"."quotes"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_items_invoice_idx" ON "invoice_items" USING btree ("invoice_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_payments_tenant_receipt_uq" ON "invoice_payments" USING btree ("tenant_id","receipt_number");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_payments_cash_uq" ON "invoice_payments" USING btree ("cash_transaction_id");--> statement-breakpoint
CREATE INDEX "invoice_payments_invoice_idx" ON "invoice_payments" USING btree ("invoice_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_tenant_number_uq" ON "invoices" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE INDEX "invoices_tenant_status_due_idx" ON "invoices" USING btree ("tenant_id","status","due_date");--> statement-breakpoint
CREATE INDEX "invoices_customer_idx" ON "invoices" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "invoices_project_idx" ON "invoices" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_tenant_term_uq" ON "invoices" USING btree ("tenant_id","term_id") WHERE "invoices"."status" <> 'cancelled' and "invoices"."term_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_tenant_quote_uq" ON "invoices" USING btree ("tenant_id","quote_id") WHERE "invoices"."status" <> 'cancelled' and "invoices"."quote_id" is not null;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_invoice_fk" FOREIGN KEY ("tenant_id","invoice_id") REFERENCES "public"."invoices"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notifications_invoice_idx" ON "notifications" USING btree ("invoice_id","kind","created_at");--> statement-breakpoint
CREATE POLICY "invoice_items_tenant_isolation" ON "invoice_items" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "invoice_payments_tenant_isolation" ON "invoice_payments" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "invoices_tenant_isolation" ON "invoices" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
-- Shared tax table: tenants read it, only migrations change it.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "tax_rates" FROM app_user;--> statement-breakpoint
INSERT INTO "tax_rates" ("code", "effective_from", "rate", "basis") VALUES
	('ppn', '2010-01-01', 10.00, 'UU 42/2009'),
	('ppn', '2022-04-01', 11.00, 'UU 7/2021 (HPP)'),
	('ppn', '2025-01-01', 12.00, 'UU 7/2021 (HPP), PMK 131/2024'),
	('pph23', '2009-01-01', 2.00, 'UU 36/2008 pasal 23'),
	('pph4_2_small', '2022-02-21', 1.75, 'PP 9/2022'),
	('pph4_2_medium_large', '2022-02-21', 2.65, 'PP 9/2022'),
	('pph4_2_uncertified', '2022-02-21', 4.00, 'PP 9/2022');
