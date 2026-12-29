CREATE TABLE "organisation_logos" (
	"org_id" uuid PRIMARY KEY NOT NULL,
	"bytes" "bytea" NOT NULL,
	"version" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "organisation_logos_size" CHECK (octet_length("organisation_logos"."bytes") between 57 and 307200),
	CONSTRAINT "organisation_logos_png" CHECK (substring("organisation_logos"."bytes" from 1 for 8) = '\x89504e470d0a1a0a'::bytea)
);
--> statement-breakpoint
ALTER TABLE "organisation_logos" ADD CONSTRAINT "organisation_logos_org_id_organisations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;