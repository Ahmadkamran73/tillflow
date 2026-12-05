CREATE TABLE "platform_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"price_cents" integer,
	"trial_days" integer DEFAULT 14 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "platform_settings_singleton" CHECK ("platform_settings"."id" = 1),
	CONSTRAINT "platform_settings_price" CHECK ("platform_settings"."price_cents" is null or ("platform_settings"."price_cents" between 1 and 10000000)),
	CONSTRAINT "platform_settings_trial" CHECK ("platform_settings"."trial_days" between 0 and 365)
);
--> statement-breakpoint
CREATE TABLE "platform_settings_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_by" uuid,
	"old_price_cents" integer,
	"new_price_cents" integer NOT NULL,
	"old_trial_days" integer NOT NULL,
	"new_trial_days" integer NOT NULL,
	"note" text NOT NULL
);
