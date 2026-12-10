CREATE TYPE "public"."asset_category" AS ENUM('welding', 'power', 'vehicle', 'lifting', 'tool', 'property', 'office', 'other');--> statement-breakpoint
CREATE TYPE "public"."asset_meter_unit" AS ENUM('km', 'hours');--> statement-breakpoint
CREATE TYPE "public"."asset_status" AS ENUM('active', 'repair', 'broken', 'retired');--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'asset_service_due';--> statement-breakpoint
CREATE TABLE "asset_moves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"asset_id" uuid NOT NULL,
	"date" date NOT NULL,
	"project_id" uuid,
	"location" text,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_moves_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "asset_moves" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "asset_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"asset_id" uuid NOT NULL,
	"name" text NOT NULL,
	"interval_months" integer,
	"interval_meter" numeric(12, 1),
	"next_due_on" date,
	"next_due_meter" numeric(12, 1),
	"notes" text,
	"reminded_stage" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_schedules_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "asset_schedules_interval_positive" CHECK (("asset_schedules"."interval_months" is null or "asset_schedules"."interval_months" > 0) and ("asset_schedules"."interval_meter" is null or "asset_schedules"."interval_meter" > 0)),
	CONSTRAINT "asset_schedules_reminded_stage" CHECK ("asset_schedules"."reminded_stage" is null or "asset_schedules"."reminded_stage" in ('soon', 'overdue'))
);
--> statement-breakpoint
ALTER TABLE "asset_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "asset_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"asset_id" uuid NOT NULL,
	"schedule_id" uuid,
	"date" date NOT NULL,
	"title" text NOT NULL,
	"meter_reading" numeric(12, 1),
	"cost" numeric(15, 2),
	"vendor_id" uuid,
	"cash_transaction_id" uuid,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_services_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "asset_services_cost_positive" CHECK ("asset_services"."cost" is null or "asset_services"."cost" >= 0)
);
--> statement-breakpoint
ALTER TABLE "asset_services" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"code" text,
	"name" text NOT NULL,
	"category" "asset_category" NOT NULL,
	"brand" text,
	"serial_number" text,
	"plate_number" text,
	"status" "asset_status" DEFAULT 'active' NOT NULL,
	"purchased_on" date,
	"purchase_price" numeric(15, 2),
	"meter_unit" "asset_meter_unit",
	"meter_reading" numeric(12, 1),
	"meter_read_on" date,
	"project_id" uuid,
	"location" text,
	"photo_file_id" uuid,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assets_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "assets_meter" CHECK ("assets"."meter_unit" is not null or ("assets"."meter_reading" is null and "assets"."meter_read_on" is null)),
	CONSTRAINT "assets_meter_positive" CHECK ("assets"."meter_reading" is null or "assets"."meter_reading" >= 0)
);
--> statement-breakpoint
ALTER TABLE "assets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "asset_id" uuid;--> statement-breakpoint
ALTER TABLE "asset_moves" ADD CONSTRAINT "asset_moves_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_moves" ADD CONSTRAINT "asset_moves_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_moves" ADD CONSTRAINT "asset_moves_asset_fk" FOREIGN KEY ("tenant_id","asset_id") REFERENCES "public"."assets"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_moves" ADD CONSTRAINT "asset_moves_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_schedules" ADD CONSTRAINT "asset_schedules_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_schedules" ADD CONSTRAINT "asset_schedules_asset_fk" FOREIGN KEY ("tenant_id","asset_id") REFERENCES "public"."assets"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_schedule_id_asset_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."asset_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_cash_transaction_id_cash_transactions_id_fk" FOREIGN KEY ("cash_transaction_id") REFERENCES "public"."cash_transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_asset_fk" FOREIGN KEY ("tenant_id","asset_id") REFERENCES "public"."assets"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_vendor_fk" FOREIGN KEY ("tenant_id","vendor_id") REFERENCES "public"."vendors"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_photo_fk" FOREIGN KEY ("tenant_id","photo_file_id") REFERENCES "public"."files"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_moves_asset_idx" ON "asset_moves" USING btree ("tenant_id","asset_id","date");--> statement-breakpoint
CREATE INDEX "asset_moves_project_idx" ON "asset_moves" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE INDEX "asset_schedules_asset_idx" ON "asset_schedules" USING btree ("tenant_id","asset_id");--> statement-breakpoint
CREATE INDEX "asset_schedules_due_idx" ON "asset_schedules" USING btree ("tenant_id","next_due_on");--> statement-breakpoint
CREATE INDEX "asset_services_asset_idx" ON "asset_services" USING btree ("tenant_id","asset_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "asset_services_cash_uq" ON "asset_services" USING btree ("cash_transaction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assets_tenant_code_uq" ON "assets" USING btree ("tenant_id",lower("code")) WHERE "assets"."code" is not null;--> statement-breakpoint
CREATE INDEX "assets_project_idx" ON "assets" USING btree ("tenant_id","project_id");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_asset_fk" FOREIGN KEY ("tenant_id","asset_id") REFERENCES "public"."assets"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "asset_moves_tenant_isolation" ON "asset_moves" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "asset_schedules_tenant_isolation" ON "asset_schedules" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "asset_services_tenant_isolation" ON "asset_services" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "assets_tenant_isolation" ON "assets" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TRIGGER "assets_audit" AFTER INSERT OR UPDATE OR DELETE ON "assets" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "asset_schedules_audit" AFTER INSERT OR UPDATE OR DELETE ON "asset_schedules" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "asset_services_audit" AFTER INSERT OR UPDATE OR DELETE ON "asset_services" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('title');