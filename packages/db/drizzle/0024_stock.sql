CREATE TYPE "public"."offcut_status" AS ENUM('available', 'used', 'scrapped');--> statement-breakpoint
CREATE TYPE "public"."stock_movement_kind" AS ENUM('purchase', 'in', 'use', 'return', 'adjust');--> statement-breakpoint
CREATE TABLE "offcuts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"material_id" uuid,
	"description" text NOT NULL,
	"size" text NOT NULL,
	"qty" integer DEFAULT 1 NOT NULL,
	"location" text,
	"source_project_id" uuid,
	"status" "offcut_status" DEFAULT 'available' NOT NULL,
	"used_project_id" uuid,
	"used_on" date,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offcuts_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "offcuts_qty_positive" CHECK ("offcuts"."qty" > 0)
);
--> statement-breakpoint
ALTER TABLE "offcuts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stock_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"material_id" uuid,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"min_qty" numeric(14, 3),
	"location" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_items_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "stock_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text DEFAULT current_setting('app.tenant_id', true) NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"date" date NOT NULL,
	"kind" "stock_movement_kind" NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"unit_cost" numeric(15, 2),
	"project_id" uuid,
	"purchase_receipt_id" uuid,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "stock_movements_qty_nonzero" CHECK ("stock_movements"."qty" <> 0),
	CONSTRAINT "stock_movements_direction" CHECK (("stock_movements"."kind" in ('purchase', 'in', 'return') and "stock_movements"."qty" > 0)
        or ("stock_movements"."kind" = 'use' and "stock_movements"."qty" < 0)
        or "stock_movements"."kind" = 'adjust'),
	CONSTRAINT "stock_movements_project" CHECK (("stock_movements"."kind" in ('use', 'return')) = ("stock_movements"."project_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "offcuts" ADD CONSTRAINT "offcuts_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offcuts" ADD CONSTRAINT "offcuts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offcuts" ADD CONSTRAINT "offcuts_material_fk" FOREIGN KEY ("tenant_id","material_id") REFERENCES "public"."materials"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offcuts" ADD CONSTRAINT "offcuts_source_project_fk" FOREIGN KEY ("tenant_id","source_project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offcuts" ADD CONSTRAINT "offcuts_used_project_fk" FOREIGN KEY ("tenant_id","used_project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_material_fk" FOREIGN KEY ("tenant_id","material_id") REFERENCES "public"."materials"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_fk" FOREIGN KEY ("tenant_id","stock_item_id") REFERENCES "public"."stock_items"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."projects"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_receipt_fk" FOREIGN KEY ("tenant_id","purchase_receipt_id") REFERENCES "public"."purchase_receipts"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offcuts_tenant_status_idx" ON "offcuts" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_items_tenant_name_unit_uq" ON "stock_items" USING btree ("tenant_id",lower("name"),"unit");--> statement-breakpoint
CREATE INDEX "stock_items_material_idx" ON "stock_items" USING btree ("tenant_id","material_id");--> statement-breakpoint
CREATE INDEX "stock_movements_item_idx" ON "stock_movements" USING btree ("tenant_id","stock_item_id","date");--> statement-breakpoint
CREATE INDEX "stock_movements_project_idx" ON "stock_movements" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE POLICY "offcuts_tenant_isolation" ON "offcuts" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "stock_items_tenant_isolation" ON "stock_items" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "stock_movements_tenant_isolation" ON "stock_movements" AS PERMISSIVE FOR ALL TO public USING (tenant_id = current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE TRIGGER "stock_items_audit" AFTER INSERT OR UPDATE OR DELETE ON "stock_items" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('name');--> statement-breakpoint
CREATE TRIGGER "offcuts_audit" AFTER INSERT OR UPDATE OR DELETE ON "offcuts" FOR EACH ROW EXECUTE FUNCTION "public"."audit_row"('description');
