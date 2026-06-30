CREATE TABLE "frontend_user_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "frontend_user_verifications" ADD CONSTRAINT "frontend_user_verifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frontend_user_verifications" ADD CONSTRAINT "frontend_user_verifications_user_id_frontend_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."frontend_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "frontend_user_verifications_user_idx" ON "frontend_user_verifications" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "frontend_user_verifications_tenant_idx" ON "frontend_user_verifications" USING btree ("tenant_id");