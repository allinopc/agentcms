CREATE TABLE "tenant_stripe_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"secret_key_enc" text NOT NULL,
	"webhook_secret_enc" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenant_alipay_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"app_id" text NOT NULL,
	"gateway_url" text NOT NULL,
	"private_key_enc" text NOT NULL,
	"public_key_enc" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenant_stripe_configs" ADD CONSTRAINT "tenant_stripe_configs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_alipay_configs" ADD CONSTRAINT "tenant_alipay_configs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_stripe_configs_tenant_unique" ON "tenant_stripe_configs" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_alipay_configs_tenant_unique" ON "tenant_alipay_configs" USING btree ("tenant_id");