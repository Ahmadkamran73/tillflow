CREATE TABLE "account_closures" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"prior_status" text NOT NULL,
	"cancelled_at" timestamp with time zone,
	"reminder_sent_at" timestamp with time zone,
	"erased_at" timestamp with time zone,
	"purged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_closures_prior_status" CHECK ("account_closures"."prior_status" in ('trial', 'active', 'read_only')),
	CONSTRAINT "account_closures_effective" CHECK ("account_closures"."effective_at" > "account_closures"."requested_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "account_closures_one_open_idx" ON "account_closures" USING btree ("org_id") WHERE "account_closures"."cancelled_at" is null and "account_closures"."erased_at" is null;--> statement-breakpoint
CREATE INDEX "account_closures_org_idx" ON "account_closures" USING btree ("org_id","requested_at");