import { expect, type Page } from "@playwright/test";
import { config } from "dotenv";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { makeReference } from "../../src/lib/billing/reference";
import { hydrated } from "./helpers";

// Set-up shared by specs. DIRECT_URL (local only) acts as an administrator or as a job would.

config({ path: ".env.local", quiet: true });
// These helpers write as an administrator, so they refuse any database that is not on this machine.
const host = new URL(process.env.DIRECT_URL ?? "postgres://unset").hostname;
if (!["127.0.0.1", "localhost"].includes(host)) {
  throw new Error("DIRECT_URL must point at a local database for the e2e tests");
}
// No end(): a worker may still need it for a later test; the process exit closes it.
export const sql = postgres(process.env.DIRECT_URL ?? "", { max: 2, onnotice: () => {} });

/** What the billing job does: a subscription and one issued invoice. */
export async function issueInvoice(orgId: string) {
  await sql`insert into subscriptions (id, org_id, status, price_cents)
            values (${randomUUID()}, ${orgId}, 'trial', 4900) on conflict (org_id) do nothing`;
  const reference = makeReference("1126");
  const figures = {
    id: randomUUID(),
    org_id: orgId,
    period_start: "2026-11-01",
    period_end: "2026-12-01",
    amount_ex_vat_cents: 4900,
    vat_rate_bp: 2300,
    vat_cents: 1127,
    total_cents: 6027,
    due_on: "2099-01-01",
    payment_reference: reference,
    supplier_name: "Tillflow Test Ltd",
    supplier_address: "1 Test Street, Dublin",
    supplier_vat_number: "IE1234567FA",
  };
  const [row] = await sql`select ops.billing_issue_invoice(${sql.json(figures)}) as r`;
  return { reference, id: figures.id, no: (row!.r as { invoice_no: number }).invoice_no };
}

/** Switches the business type behind the app's back, to reach another type's fields. */
export const setBusinessType = (orgId: string, type: string) =>
  sql`update organisations set business_type = ${type} where id = ${orgId}`;

export async function saveProduct(page: Page) {
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);
}

export async function addProduct(
  page: Page,
  orgId: string,
  p: { name: string; price: string; barcode?: string; age?: boolean },
) {
  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill(p.name);
  await page.getByLabel("Price (including VAT)").fill(p.price);
  if (p.barcode) await page.getByLabel("Barcode").fill(p.barcode);
  if (p.age) await page.getByLabel("Age-restricted (ask for ID)").check();
  await saveProduct(page);
}
