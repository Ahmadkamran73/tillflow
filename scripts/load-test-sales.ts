/**
 * Sale-write load test. Creates its own shop, then runs N virtual tills in parallel. Each till posts
 * its sales one after another through ops.record_sale (the function POST /api/v1/sync/sales calls
 * after its checks), the way a till drains its outbox. Then it replays a sample of sales (they must
 * all answer "duplicate") and checks the books: sales, lines, payments, stock and VAT add up exactly.
 *
 * LOCAL OR STAGING ONLY: sales are append-only and cannot be deleted. Refuses a non-local database
 * unless --allow-remote; never run it against the production project.
 *
 *   pnpm exec tsx scripts/load-test-sales.ts [--tills 10] [--sales 300] [--url-env DIRECT_URL] [--allow-remote]
 *
 * "--sales" is per till. Prints one JSON report and exits 1 if a check or a threshold fails.
 * Thresholds (a pilot shop sells well under 1 sale a second): p95 under 250 ms, p99 under 1000 ms,
 * zero errors, every check true. What it does NOT cover: HTTP, TLS, Zod, the Next.js process, the
 * pooler. Run it through the pooler URL on staging to include the pooler.
 */
import { config } from "dotenv";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const url = process.env[arg("url-env") ?? "DIRECT_URL"];
if (!url) {
  console.error("database URL is not set");
  process.exit(1);
}
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && !process.argv.includes("--allow-remote")) {
  console.error(`Refusing ${host}: not a local database. Use --allow-remote only for staging.`);
  process.exit(1);
}
const TILLS = Number(arg("tills") ?? 10);
const PER_TILL = Number(arg("sales") ?? 300);
if (!Number.isInteger(TILLS) || TILLS < 1 || TILLS > 50) throw new Error("bad --tills (1-50)");
if (!Number.isInteger(PER_TILL) || PER_TILL < 1 || PER_TILL > 5000) throw new Error("bad --sales");

const sql = postgres(url, { max: TILLS + 2, onnotice: () => {} });
const ms = () => performance.now();

async function main() {
  const org = randomUUID();
  const loc = randomUUID();
  const user = randomUUID();
  const pid = randomUUID();
  const vid = randomUUID();
  await sql`insert into organisations (id, name, business_type) values (${org}, ${"Load test " + Date.now()}, 'general')`;
  await sql`insert into locations (id, org_id, name) values (${loc}, ${org}, 'Main')`;
  await sql`insert into memberships (id, org_id, user_id, role) values (${randomUUID()}, ${org}, ${user}, 'cashier')`;
  await sql`insert into memberships (id, org_id, user_id, role) values (${randomUUID()}, ${org}, ${randomUUID()}, 'owner')`;
  await sql`insert into products (id, org_id, name, tax_category, track_stock) values (${pid}, ${org}, 'Tea', 'STANDARD', true)`;
  await sql`insert into variants (id, org_id, product_id, price_incl_vat_cents) values (${vid}, ${org}, ${pid}, 350)`;
  const tills: string[] = [];
  for (let i = 0; i < TILLS; i++) {
    const id = randomUUID();
    tills.push(id);
    await sql`insert into registers (id, org_id, location_id, name, device_token_hash)
              values (${id}, ${org}, ${loc}, ${"Till " + (i + 1)}, ${randomUUID().replace(/-/g, "").padEnd(64, "0")})`;
  }

  // Two cups of 3.50 tea at 23% VAT: net 569, VAT 131, gross 700.
  const payload = (reg: string, seq: number, id: string) => ({
    sale: {
      id,
      org_id: org,
      register_id: reg,
      user_id: user,
      receipt_seq: seq,
      mode: "eat_in",
      completed_at: new Date().toISOString(),
      priced_as_of: new Date().toISOString(),
      items_total: 700,
      vat: 131,
      non_vat: 0,
      cash_rounding: 0,
      amount_due: 700,
      client_due: 700,
    },
    lines: [
      {
        kind: "item",
        variant_id: vid,
        product_id: pid,
        name: "Tea",
        qty: 2,
        unit_price_cents: 350,
        modifiers: [],
        discount_cents: 0,
        tax_category: "STANDARD",
        tax_rate_bp: 2300,
        net_cents: 569,
        vat_cents: 131,
        gross_cents: 700,
      },
    ],
    payment: { method: "cash", amount: 700, tendered: 1000, change: 300 },
  });

  const latencies: number[] = [];
  const sent: { reg: string; seq: number; id: string }[] = [];
  let errors = 0;
  const firstError: string[] = [];
  const t0 = ms();
  await Promise.all(
    tills.map(async (reg) => {
      for (let seq = 1; seq <= PER_TILL; seq++) {
        const id = randomUUID();
        const start = ms();
        try {
          await sql`select ops.record_sale(${sql.json(payload(reg, seq, id))}) as r`;
          latencies.push(ms() - start);
          sent.push({ reg, seq, id });
        } catch (e) {
          errors++;
          if (firstError.length < 3) firstError.push(String((e as Error).message).slice(0, 200));
        }
      }
    }),
  );
  const wall = ms() - t0;

  // A flaky network makes a till send a sale twice: the replay must change nothing.
  const replaySample = sent.slice(0, Math.min(50, sent.length));
  const replayCounts =
    await sql`select (select count(*) from sales where org_id = ${org})::int as n`;
  for (const s of replaySample) {
    await sql`select ops.record_sale(${sql.json(payload(s.reg, s.seq, s.id))})`.catch(() => {
      errors++;
    });
  }

  const [books] = await sql`
    select (select count(*) from sales where org_id = ${org})::int as sales,
           (select count(*) from sale_lines where org_id = ${org})::int as lines,
           (select count(*) from payments where org_id = ${org})::int as payments,
           (select coalesce(sum(vat_cents), 0) from sales where org_id = ${org})::int as vat,
           (select coalesce(sum(items_total_cents), 0) from sales where org_id = ${org})::int as total,
           (select coalesce(sum(qty_delta), 0) from stock_movements where org_id = ${org} and reason = 'sale')::int as stock`;
  const ok = sent.length;
  const checks = {
    noErrors: errors === 0,
    salesStoredOnce: books!.sales === ok && books!.sales === replayCounts[0]!.n,
    linesMatch: books!.lines === ok,
    paymentsMatch: books!.payments === ok,
    vatAddsUp: books!.vat === ok * 131,
    totalAddsUp: books!.total === ok * 700,
    stockAddsUp: books!.stock === -2 * ok,
  };
  const sorted = [...latencies].sort((a, b) => a - b);
  const pct = (p: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
  const report = {
    tills: TILLS,
    salesPerTill: PER_TILL,
    accepted: ok,
    errors,
    firstErrors: firstError,
    wallSeconds: Math.round(wall / 100) / 10,
    salesPerSecond: Math.round((ok / (wall / 1000)) * 10) / 10,
    latencyMs: { p50: pct(50), p95: pct(95), p99: pct(99), max: sorted.at(-1) ?? 0 },
    checks,
    thresholds: { p95Under250: pct(95) < 250, p99Under1000: pct(99) < 1000 },
  };
  console.log(JSON.stringify(report, null, 2));
  await sql.end();
  const pass =
    Object.values(checks).every(Boolean) && Object.values(report.thresholds).every(Boolean);
  process.exit(pass ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await sql.end({ timeout: 1 }).catch(() => {});
  process.exit(1);
});
