import { NextResponse } from "next/server";
import { createSupabaseServerClient, getAuthUser } from "@/lib/auth";
import { reportError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/account/my-data: what Tillflow holds about the signed-in person themselves, as a
 * JSON download. Any signed-in user; the database function reads only the caller's own rows and
 * writes an audit row. 5 per hour per user.
 */
export async function GET() {
  const user = await getAuthUser();
  if (!user) return new Response(null, { status: 401 });
  const limit = await rateLimit("export", user.id);
  if (!limit.allowed) return new Response(null, { status: 429 });

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("export_my_data");
  if (error?.code === "54000") return new Response(null, { status: 429 });
  if (error || !data) {
    await reportError(error ?? new Error("empty export"), {
      source: "server",
      route: "my-data",
    });
    return new Response(null, { status: 500 });
  }
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="my-tillflow-data.json"',
      "Cache-Control": "no-store",
    },
  });
}
