CREATE TYPE "public"."cash_account_kind" AS ENUM('cash', 'bank');--> statement-breakpoint
CREATE TYPE "public"."cash_direction" AS ENUM('in', 'out');--> statement-breakpoint
CREATE TYPE "public"."cash_source" AS ENUM('manual', 'transfer', 'import', 'invoice_payment');--> statement-breakpoint
CREATE TYPE "public"."project_cost_type" AS ENUM('material', 'labor', 'subcontract', 'other');--> statement-breakpoint
CREATE TABLE "cash_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"name" text NOT NULL,
	"kind" "cash_account_kind" NOT NULL,
	"bank_name" text,
	"account_number" text,
	"opening_balance" numeric(15, 2) DEFAULT '0' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_accounts_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "cash_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cash_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"direction" "cash_direction" NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_categories_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "cash_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cash_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"account_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"row_count" integer NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_imports_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "cash_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cash_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"account_id" uuid NOT NULL,
	"date" date NOT NULL,
	"direction" "cash_direction" NOT NULL,
	"amount" numeric(15, 2) NOT NULL,
	"description" text NOT NULL,
	"category_id" uuid,
	"project_id" uuid,
	"cost_type" "project_cost_type",
	"receipt_file_id" uuid,
	"source" "cash_source" DEFAULT 'manual' NOT NULL,
	"transfer_id" uuid,
	"import_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_transactions_amount_positive" CHECK ("cash_transactions"."amount" > 0),
	CONSTRAINT "cash_transactions_cost_type_needs_project" CHECK ("cash_transactions"."cost_type" is null or ("cash_transactions"."project_id" is not null and "cash_transactions"."direction" = 'out')),
	CONSTRAINT "cash_transactions_category_unless_transfer" CHECK (("cash_transactions"."transfer_id" is null) = ("cash_transactions"."category_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "cash_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cash_accounts" ADD CONSTRAINT "cash_accounts_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_categories" ADD CONSTRAINT "cash_categories_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_imports" ADD CONSTRAINT "cash_imports_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_imports" ADD CONSTRAINT "cash_imports_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_imports" ADD CONSTRAINT "cash_imports_account_fk" FOREIGN KEY ("tenant_id","account_id") REFERENCES "public"."cash_accounts"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_account_fk" FOREIGN KEY ("tenant_id","account_id") REFERENCES "public"."cash_accounts"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_category_fk" FOREIGN KEY ("tenant_id","category_id") REFERENCES "public"."cash_categories"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_receipt_fk" FOREIGN KEY ("tenant_id","receipt_file_id") REFERENCES "public"."files"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transactions" ADD CONSTRAINT "cash_transactions_import_fk" FOREIGN KEY ("tenant_id","import_id") REFERENCES "public"."cash_imports"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cash_accounts_tenant_name_uq" ON "cash_accounts" USING btree ("tenant_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "cash_categories_tenant_name_uq" ON "cash_categories" USING btree ("tenant_id","direction","name");--> statement-breakpoint
CREATE INDEX "cash_transactions_account_date_idx" ON "cash_transactions" USING btree ("tenant_id","account_id","date");--> statement-breakpoint
CREATE INDEX "cash_transactions_date_idx" ON "cash_transactions" USING btree ("tenant_id","date");--> statement-breakpoint
CREATE INDEX "cash_transactions_project_idx" ON "cash_transactions" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "cash_transactions_transfer_idx" ON "cash_transactions" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "cash_transactions_import_idx" ON "cash_transactions" USING btree ("import_id");--> statement-breakpoint
CREATE POLICY "cash_accounts_tenant_isolation" ON "cash_accounts" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "cash_categories_tenant_isolation" ON "cash_categories" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "cash_imports_tenant_isolation" ON "cash_imports" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "cash_transactions_tenant_isolation" ON "cash_transactions" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));