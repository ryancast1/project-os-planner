import { createClient } from "@supabase/supabase-js";
import { ranges, type RangeKey } from "@/lib/home";
import { ConnectionError, readHome } from "./netatmo";

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const range = params.get("range") ?? "Today";
  const offset = Number(params.get("offset") ?? 0);
  const anchor = Number(params.get("anchor"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(offset) || offset < 0 || offset > now / 86400 ||
      (offset > 0 && (!Number.isInteger(anchor) || anchor <= 0 || anchor > now))) {
    return reply({ error: "Invalid history window." }, 400);
  }
  if (!Object.hasOwn(ranges, range)) return reply({ error: "Invalid time range." }, 400);
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return reply({ error: "Sign in to view Home." }, 401);
  const owner = process.env.NETATMO_OWNER_ID;
  if (!owner) return reply({ error: "Home hasn’t been configured on this server." }, 503);

  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await db.auth.getUser(authorization.slice(7));
    if (!user) return reply({ error: "Sign in to view Home." }, 401);
    if (user.id !== owner) return reply({ error: "This station belongs to another account." }, 403);
    return reply(await readHome(db, range as RangeKey, offset, anchor));
  } catch (error) {
    return reply({ error: error instanceof ConnectionError ? error.message : "Can’t reach Netatmo right now. Try again shortly." }, 503);
  }
}
