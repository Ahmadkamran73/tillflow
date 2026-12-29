import type { NextRequest } from "next/server";
import { z } from "zod";
import { authenticateDevice } from "@/lib/device/auth";
import { deviceLogo } from "@/lib/device/service";
import { createMemoryLimiter } from "@/lib/rate-limit/memory";

export const dynamic = "force-dynamic";

const limiter = createMemoryLimiter(10, 60_000);

/**
 * GET /api/v1/register/logo?orgId=: the shop's logo (PNG) for a paired till, which asks only when
 * the catalogue feed names a version it does not hold. The shop comes from the device token.
 */
export async function GET(request: NextRequest) {
  const orgId = z.uuid().safeParse(request.nextUrl.searchParams.get("orgId"));
  if (!orgId.success) return Response.json({ error: "bad org" }, { status: 400 });
  const auth = await authenticateDevice(orgId.data);
  if (!auth.ok) return Response.json({ error: "not allowed" }, { status: auth.status });
  if (!limiter.take(auth.registerId)) {
    return Response.json({ error: "slow down" }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const logo = await deviceLogo(auth.tokenHash);
  if (!logo) return Response.json({ error: "not found" }, { status: 404 });
  return new Response(new Uint8Array(logo), {
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
  });
}
