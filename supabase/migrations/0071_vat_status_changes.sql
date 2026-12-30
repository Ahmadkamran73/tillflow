CREATE TABLE "vat_status_changes" (
	"org_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"registered" boolean NOT NULL,
	"changed_by" uuid NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vat_status_changes_org_id_valid_from_pk" PRIMARY KEY("org_id","valid_from")
);
--> statement-breakpoint
ALTER TABLE "vat_status_changes" ADD CONSTRAINT "vat_status_changes_org_id_organisations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organisations"("id") ON DELETE no action ON UPDATE no action;