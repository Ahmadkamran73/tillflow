/**
 * Integrity check for a database that was just RESTORED (point-in-time recovery or a backup copy).
 * Read-only: it runs in a READ ONLY transaction, so it is safe on any project.
 *
 *   pnpm check:restore                          # local DB (DIRECT_URL)
 *   pnpm check:restore --url-env=RESTORE_URL    # a restored copy: put its session-pooler URL in .env.local
 *
 * Fails (exit 1) when something that must always hold does not. Prints the newest records so you
 * can see how far back the restore point is, and row counts to compare with the live project.
 * Procedure: docs/RUNBOOK.md, "Restore test".
 */
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });

const urlEnv = process.argv.find((a) => a.startsWith("--url-env="))?.split("=")[1] ?? "DIRECT_URL";
const url = process.env[urlEnv];
if (!url) {
  console.error(`check-restore: ${urlEnv} is not set`);
  process.exit(1);
}
const sql = postgres(url, { max: 1, onnotice: () => {} });

type Check = { name: string; bad: number; detail?: string };

async function main() {
  const out = await sql.begin("read only", async (tx) => {
    const checks: Check[] = [];
    const one = async (name: string, q: Promise<{ bad: number }[]>, detail?: string) => {
      checks.push({ name, bad: Number((await q)[0]?.bad ?? 0), detail });
    };

    await one(
      "every public table has row level security and a policy",
      tx`select count(*)::int as bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind in ('r','p')
            and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))`,
    );
    await one(
      "the append-only guards exist on the books",
      tx`select (6 - count(distinct c.relname))::int as bad
           from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
          where not t.tgisinternal and n.nspname = 'public'
            and c.relname in ('sales','sale_lines','payments','refunds','audit_log','stock_movements')`,
      "a restore from a plain dump can drop triggers: a missing guard means sales could be edited",
    );
    await one(
      "each sale's VAT equals the VAT of its lines",
      tx`select count(*)::int as bad from sales s
          left join (select sale_id, sum(vat_cents) v from sale_lines group by sale_id) l on l.sale_id = s.id
          where s.vat_cents <> coalesce(l.v, 0)`,
    );
    await one(
      "each sale's payments add up to the amount due",
      tx`select count(*)::int as bad from sales s
          left join (select sale_id, sum(amount_cents) a from payments group by sale_id) p on p.sale_id = s.id
          where s.amount_due_cents <> coalesce(p.a, 0)`,
    );
    await one(
      "no sale line or payment without its sale",
      tx`select ((select count(*) from sale_lines l where not exists (select 1 from sales s where s.id = l.sale_id))
               + (select count(*) from payments p where not exists (select 1 from sales s where s.id = p.sale_id)))::int as bad`,
    );
    await one(
      "billing invoice numbers have no gaps",
      tx`select coalesce(max(invoice_no) - count(*), 0)::int as bad from billing_invoices`,
    );
    await one(
      "no business without an owner (unless closed)",
      tx`select count(*)::int as bad from organisations o
          where o.status <> 'closed'
            and not exists (select 1 from memberships m where m.org_id = o.id and m.role = 'owner')`,
    );
    await one(
      "stock levels equal the stock ledger",
      tx`select count(*)::int as bad from stock_levels sl
          where sl.on_hand <> coalesce((select sum(m.qty_delta) from stock_movements m
                                         where m.variant_id = sl.variant_id and m.location_id = sl.location_id), 0)`,
    );

    const [counts] = await tx`
      select (select count(*) from organisations)::int as organisations,
             (select count(*) from sales)::int as sales,
             (select count(*) from refunds)::int as refunds,
             (select count(*) from billing_invoices)::int as invoices,
             (select count(*) from audit_log)::int as audit_rows,
             (select count(*) from memberships)::int as memberships`;
    const [newest] = await tx`
      select (select max(received_at) from sales) as newest_sale,
             (select max(created_at) from audit_log) as newest_audit_row,
             now() as database_time`;
    return { checks, counts, newest };
  });

  const failed = out.checks.filter((c) => c.bad > 0);
  for (const c of out.checks) {
    console.log(`${c.bad === 0 ? "PASS" : "FAIL"}  ${c.name}${c.bad ? ` (${c.bad})` : ""}`);
    if (c.bad && c.detail) console.log(`      ${c.detail}`);
  }
  console.log("\nrow counts:", JSON.stringify(out.counts));
  console.log("newest records:", JSON.stringify(out.newest));
  console.log(failed.length ? `\n${failed.length} check(s) FAILED` : "\nall checks passed");
  await sql.end();
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await sql.end({ timeout: 1 }).catch(() => {});
  process.exit(1);
});
