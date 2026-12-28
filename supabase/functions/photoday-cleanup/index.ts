import { json, requireCron } from "../_shared/http.ts";
import { supabase } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const denied = await requireCron(req);
  if (denied) return denied;
  const sevenAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const fourteenAgo = new Date(Date.now() - 14 * 86400_000).toISOString();

  await Promise.all([
    supabase.from("photos").delete().eq("status", "rejected"),
    supabase.from("photos").delete().eq("status", "pending").lt("uploaded_at", sevenAgo),
    supabase.from("photos").delete().eq("status", "approved").lt("uploaded_at", sevenAgo),
    supabase.from("wikimedia_cache").delete().lt("fetched_at", sevenAgo).not("used_on", "is", null),
    supabase.from("wikimedia_cache").delete().lt("fetched_at", fourteenAgo).is("used_on", null),
  ]);
  return json({ ok: true });
});