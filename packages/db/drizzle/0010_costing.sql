CREATE TYPE "public"."cost_section" AS ENUM('material', 'consumable', 'labor', 'subcontract', 'transport', 'other');--> statement-breakpoint
CREATE TYPE "public"."job_kind" AS ENUM('canopy', 'railing', 'steel_structure', 'grating', 'other');--> statement-breakpoint
CREATE TYPE "public"."line_basis" AS ENUM('kg', 'stock', 'unit', 'percent', 'per_kg');--> statement-breakpoint
CREATE TYPE "public"."material_category" AS ENUM('wf', 'h_beam', 'unp', 'cnp', 'angle', 'pipe', 'hollow', 'plate', 'rebar', 'stainless', 'consumable', 'other');--> statement-breakpoint
CREATE TYPE "public"."material_form" AS ENUM('length', 'sheet', 'unit');--> statement-breakpoint
CREATE TYPE "public"."price_basis" AS ENUM('kg', 'stock', 'unit');--> statement-breakpoint
CREATE TABLE "estimate_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"version_id" uuid NOT NULL,
	"section" "cost_section" NOT NULL,
	"position" integer NOT NULL,
	"material_id" uuid,
	"description" text NOT NULL,
	"basis" "line_basis" NOT NULL,
	"form" "material_form" DEFAULT 'unit' NOT NULL,
	"weight_per_unit" numeric(12, 4),
	"stock_length" numeric(12, 4),
	"sheet_width" numeric(12, 4),
	"sheet_length" numeric(12, 4),
	"length" numeric(12, 4),
	"width" numeric(12, 4),
	"qty" numeric(14, 3) NOT NULL,
	"unit" text NOT NULL,
	"unit_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"waste_percent" numeric(6, 2) DEFAULT '0' NOT NULL,
	"weight" numeric(14, 3) DEFAULT '0' NOT NULL,
	"stock_count" integer,
	"amount" numeric(15, 2) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "estimate_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "estimate_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"code" text,
	"name" text NOT NULL,
	"kind" "job_kind" NOT NULL,
	"overhead_percent" numeric(6, 2) DEFAULT '0' NOT NULL,
	"markup_percent" numeric(6, 2) DEFAULT '0' NOT NULL,
	"rounding_step" integer DEFAULT 0 NOT NULL,
	"lines" jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "estimate_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "estimate_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"estimate_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"overhead_percent" numeric(6, 2) DEFAULT '0' NOT NULL,
	"markup_percent" numeric(6, 2) DEFAULT '0' NOT NULL,
	"rounding_step" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"total_weight" numeric(14, 3) DEFAULT '0' NOT NULL,
	"material_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"consumable_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"labor_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"subcontract_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"transport_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"other_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"direct_cost" numeric(15, 2) DEFAULT '0' NOT NULL,
	"overhead" numeric(15, 2) DEFAULT '0' NOT NULL,
	"hpp" numeric(15, 2) DEFAULT '0' NOT NULL,
	"selling_price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "estimate_versions_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "estimate_versions_rounding" CHECK ("estimate_versions"."rounding_step" >= 0)
);
--> statement-breakpoint
ALTER TABLE "estimate_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "estimates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"number" text NOT NULL,
	"name" text NOT NULL,
	"kind" "job_kind" DEFAULT 'other' NOT NULL,
	"customer_id" uuid,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "estimates_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "estimates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"code" text,
	"category" "material_category" NOT NULL,
	"name" text NOT NULL,
	"spec" text,
	"form" "material_form" NOT NULL,
	"weight_per_unit" numeric(12, 4),
	"stock_length" numeric(12, 4),
	"sheet_width" numeric(12, 4),
	"sheet_length" numeric(12, 4),
	"unit" text NOT NULL,
	"price_basis" "price_basis" NOT NULL,
	"price" numeric(15, 2) DEFAULT '0' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "materials_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "materials_price_positive" CHECK ("materials"."price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "materials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "estimate_version_id" uuid;--> statement-breakpoint
ALTER TABLE "estimate_lines" ADD CONSTRAINT "estimate_lines_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_lines" ADD CONSTRAINT "estimate_lines_version_fk" FOREIGN KEY ("tenant_id","version_id") REFERENCES "public"."estimate_versions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_lines" ADD CONSTRAINT "estimate_lines_material_fk" FOREIGN KEY ("tenant_id","material_id") REFERENCES "public"."materials"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_templates" ADD CONSTRAINT "estimate_templates_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_templates" ADD CONSTRAINT "estimate_templates_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_versions" ADD CONSTRAINT "estimate_versions_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_versions" ADD CONSTRAINT "estimate_versions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_versions" ADD CONSTRAINT "estimate_versions_estimate_fk" FOREIGN KEY ("tenant_id","estimate_id") REFERENCES "public"."estimates"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_customer_fk" FOREIGN KEY ("tenant_id","customer_id") REFERENCES "public"."customers"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materials" ADD CONSTRAINT "materials_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "estimate_lines_version_idx" ON "estimate_lines" USING btree ("version_id","section","position");--> statement-breakpoint
CREATE INDEX "estimate_templates_tenant_idx" ON "estimate_templates" USING btree ("tenant_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "estimate_templates_tenant_code_uq" ON "estimate_templates" USING btree ("tenant_id","code") WHERE "estimate_templates"."code" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "estimate_versions_estimate_version_uq" ON "estimate_versions" USING btree ("estimate_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "estimates_tenant_number_uq" ON "estimates" USING btree ("tenant_id","number");--> statement-breakpoint
CREATE INDEX "estimates_tenant_updated_idx" ON "estimates" USING btree ("tenant_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "materials_tenant_code_uq" ON "materials" USING btree ("tenant_id","code") WHERE "materials"."code" is not null;--> statement-breakpoint
CREATE INDEX "materials_tenant_category_idx" ON "materials" USING btree ("tenant_id","category","name");--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_estimate_version_fk" FOREIGN KEY ("tenant_id","estimate_version_id") REFERENCES "public"."estimate_versions"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quotes_estimate_version_idx" ON "quotes" USING btree ("estimate_version_id");--> statement-breakpoint
CREATE POLICY "estimate_lines_tenant_isolation" ON "estimate_lines" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "estimate_templates_tenant_isolation" ON "estimate_templates" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "estimate_versions_tenant_isolation" ON "estimate_versions" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "estimates_tenant_isolation" ON "estimates" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "materials_tenant_isolation" ON "materials" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));