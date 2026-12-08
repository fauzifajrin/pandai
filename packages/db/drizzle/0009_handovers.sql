CREATE TYPE "public"."bast_status" AS ENUM('draft', 'signed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."delivery_status" AS ENUM('draft', 'sent', 'delivered', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."file_kind" ADD VALUE 'signed_document' BEFORE 'attachment';--> statement-breakpoint
CREATE TABLE "basts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"number" text NOT NULL,
	"status" "bast_status" DEFAULT 'draft' NOT NULL,
	"date" date NOT NULL,
	"project_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"scope_of_work" text NOT NULL,
	"reference" text,
	"progress" integer NOT NULL,
	"location" text NOT NULL,
	"party1_name" text NOT NULL,
	"party1_title" text,
	"party1_company" text NOT NULL,
	"party1_address" text NOT NULL,
	"party2_name" text NOT NULL,
	"party2_title" text,
	"party2_company" text NOT NULL,
	"party2_address" text NOT NULL,
	"notes" text,
	"signed_at" timestamp with time zone,
	"signed_file_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "basts_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "basts_progress_range" CHECK ("basts"."progress" between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "basts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "delivery_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"delivery_order_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"quote_item_id" uuid,
	"description" text NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"unit" text NOT NULL,
	"notes" text,
	CONSTRAINT "delivery_order_items_qty_positive" CHECK ("delivery_order_items"."qty" > 0)
);
--> statement-breakpoint
ALTER TABLE "delivery_order_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "delivery_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"number" text NOT NULL,
	"status" "delivery_status" DEFAULT 'draft' NOT NULL,
	"date" date NOT NULL,
	"project_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_snapshot" jsonb NOT NULL,
	"ship_to" text NOT NULL,
	"recipient_name" text,
	"recipient_phone" text,
	"vehicle" text,
	"driver_name" text,
	"notes" text,
	"sent_at" timestamp with time zone,
	"received_by" text,
	"received_date" date,
	"signed_file_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_orders_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "delivery_orders_received" CHECK ("delivery_orders"."status" <> 'delivered' or ("delivery_orders"."received_by" is not null and "delivery_orders"."received_date" is not null))
);
--> statement-breakpoint
ALTER TABLE "delivery_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "bast_id" uuid;--> statement-breakpoint
ALTER TABLE "project_terms" ADD COLUMN "requires_bast" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "delivery_number_format" text DEFAULT 'SJ/{YYYY}/{MM}/{####}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "delivery_number_reset" "number_reset" DEFAULT 'monthly' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "bast_number_format" text DEFAULT 'BAST/{YYYY}/{####}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_settings" ADD COLUMN "bast_number_reset" "number_reset" DEFAULT 'yearly' NOT NULL;--> statement-breakpoint
ALTER TABLE "quote_items" ADD CONSTRAINT "quote_items_tenant_id_uq" UNIQUE("tenant_id","id");--> statement-breakpoint
ALTER TABLE "basts" ADD CONSTRAINT "basts_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basts" ADD CONSTRAINT "basts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basts" ADD CONSTRAINT "basts_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basts" ADD CONSTRAINT "basts_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "public"."customers"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basts" ADD CONSTRAINT "basts_signed_file_fk" FOREIGN KEY ("tenant_id","signed_file_id") REFERENCES "public"."files"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_order_items" ADD CONSTRAINT "delivery_order_items_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_order_items" ADD CONSTRAINT "delivery_order_items_order_fk" FOREIGN KEY ("tenant_id","delivery_order_id") REFERENCES "public"."delivery_orders"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_order_items" ADD CONSTRAINT "delivery_order_items_quote_item_fk" FOREIGN KEY ("tenant_id","quote_item_id") REFERENCES "public"."quote_items"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "public"."customers"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_orders" ADD CONSTRAINT "delivery_orders_signed_file_fk" FOREIGN KEY ("tenant_id","signed_file_id") REFERENCES "public"."files"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "basts_tenant_number_uq" ON "basts" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE INDEX "basts_tenant_date_idx" ON "basts" USING btree ("tenant_id","date");--> statement-breakpoint
CREATE INDEX "basts_project_idx" ON "basts" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "delivery_order_items_order_idx" ON "delivery_order_items" USING btree ("delivery_order_id","position");--> statement-breakpoint
CREATE INDEX "delivery_order_items_quote_item_idx" ON "delivery_order_items" USING btree ("quote_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_orders_tenant_number_uq" ON "delivery_orders" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE INDEX "delivery_orders_tenant_date_idx" ON "delivery_orders" USING btree ("tenant_id","date");--> statement-breakpoint
CREATE INDEX "delivery_orders_project_idx" ON "delivery_orders" USING btree ("tenant_id","project_id");--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_bast_fk" FOREIGN KEY ("tenant_id","bast_id") REFERENCES "public"."basts"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "basts_tenant_isolation" ON "basts" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "delivery_order_items_tenant_isolation" ON "delivery_order_items" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "delivery_orders_tenant_isolation" ON "delivery_orders" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));