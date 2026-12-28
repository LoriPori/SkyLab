import { corsHeaders, json, requireUser } from "../_shared/http.ts";
import { supabase } from "../_shared/supabase.ts";

const VALID = new Set(["nsfw","not_weather","spam","copyright","other"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const u = await requireUser(req);
  if (!u) return json({ error: "unauthorized" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }
  const photo_id = String(body?.photo_id || "");
  const reason = String(body?.reason || "");
  if (!UUID.test(photo_id) || !VALID.has(reason)) return json({ error: "bad_request" }, 400);

  const { error: insErr } = await supabase.from("photo_reports")
    .insert({ photo_id, reporter_id: u.id, reason });
  if (insErr) {
    if (insErr.code === "23505") return json({ ok: true, duplicate: true });
    console.error("[photoday-report]", insErr.message);
    return json({ error: "db_failed" }, 500);
  }

  const { count } = await supabase.from("photo_reports")
    .select("id", { count: "exact", head: true }).eq("photo_id", photo_id);
  const n = count ?? 0;
  await supabase.from("photos")
    .update(n >= 2 ? { status: "flagged", report_count: n } : { report_count: n }).eq("id", photo_id);
  return json({ ok: true, report_count: n });
});