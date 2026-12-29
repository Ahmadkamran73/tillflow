import { sql } from "drizzle-orm";
import { check, customType, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organisations } from "./tenancy";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/**
 * The business's own logo, printed on its receipts and VAT invoices: one small PNG per business,
 * so org_id is the key. Written only by public.set_organisation_logo (owner or manager, audited);
 * reached through src/lib/storage. The byte limit is LOGO_MAX_BYTES in src/lib/logo-image.ts.
 */
export const organisationLogos = pgTable(
  "organisation_logos",
  {
    orgId: uuid("org_id")
      .primaryKey()
      .references(() => organisations.id),
    bytes: bytea("bytes").notNull(),
    /** Changes with every upload, so a till downloads the picture only when it is a new one. */
    version: text("version").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
  },
  (t) => [
    check("organisation_logos_size", sql`octet_length(${t.bytes}) between 57 and 307200`),
    // A PNG by its first bytes: nothing else (SVG, HTML) can be stored here.
    check(
      "organisation_logos_png",
      sql`substring(${t.bytes} from 1 for 8) = '\\x89504e470d0a1a0a'::bytea`,
    ),
  ],
);
