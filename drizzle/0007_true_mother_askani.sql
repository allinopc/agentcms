CREATE TABLE "tenant_allinpay_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"cus_id" text NOT NULL,
	"app_id" text NOT NULL,
	"sign_type" text DEFAULT 'RSA2' NOT NULL,
	"gateway_url" text NOT NULL,
	"private_key_enc" text NOT NULL,
	"public_key_enc" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenant_allinpay_configs" ADD CONSTRAINT "tenant_allinpay_configs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_allinpay_configs_tenant_unique" ON "tenant_allinpay_configs" USING btree ("tenant_id");