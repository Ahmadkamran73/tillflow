import "server-only";
import { createSupabaseServerClient } from "@/lib/auth";
import { getPrintedDetails, getTaxRates } from "@/lib/catalog";
import { localDate, vatRegisteredOn } from "@/lib/money";
import { getOrganisation } from "@/lib/org";
import type { ReceiptHeader } from "@/lib/register/receipt";
import { getLogo } from "@/lib/storage";

/** The shop's name, address, VAT number and logo for a report made in the back office, as of `at`. */
export async function getDocumentHeader(
  orgId: string,
  at: Date,
): Promise<{ header: ReceiptHeader; logo: string | null } | null> {
  const [org, details, taxRates, logo] = await Promise.all([
    getOrganisation(orgId),
    getPrintedDetails(orgId),
    getTaxRates(orgId),
    createSupabaseServerClient().then((s) => getLogo(s, orgId)),
  ]);
  if (!org || !details) return null;
  return {
    header: {
      name: org.name,
      legalName: org.legalName,
      vatNumber: org.vatNumber,
      ...details,
      vatRegistered: vatRegisteredOn(taxRates, "IE", localDate(at, details.timezone)),
    },
    logo,
  };
}
