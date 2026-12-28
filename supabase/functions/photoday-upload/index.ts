import { corsHeaders, json, requireUser } from "../_shared/http.ts";
import { supabase, STORAGE_BUCKET } from "../_shared/supabase.ts";
import { moderate } from "../_shared/gemini.ts";
import { sniffImage } from "../_shared/image.ts";
import { checkBan, addStrike, recordFirstSeen } from "../_shared/strikes.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  try {
    const u = await requireUser(req);
    if (!u) return json({ error: "unauthorized" }, 401);

    // Ban check first.
    const ban = await checkBan(u.id);
    if (ban.banned) return json({ error: "banned", until: ban.until }, 403);

    // Account age: prefer worker's created_at; else first-seen timestamp.
    const createdAt = u.raw.created_at || u.raw.createdAt;
    if (createdAt) {
      if (Date.now() - new Date(createdAt).getTime() < 86400_000) {
        return json({ error: "account_too_new" }, 403);
      }
    } else {
      const seen = await recordFirstSeen(u.id);
      if (seen.existed && Date.now() - new Date(seen.first_seen_at).getTime() < 86400_000) {
        return json({ error: "account_too_new" }, 403);
      }
      if (!seen.existed) return json({ error: "account_too_new", note: "first seen recorded, try again in 24h" }, 403);
    }

    // Verified email OR Google. /api/auth/me now exposes email_verified explicitly.
    const provider = u.raw.provider || u.raw.app_metadata?.provider;
    const verified = u.raw.email_verified === true || u.raw.email_verified === 1 || u.raw.emailVerified === true;
    if (provider !== "google" && !verified) return json({ error: "unverified" }, 403);

    // Rate limit: 1 upload / 24 h.
    const dayAgo = new Date(Date.now() - 86400_000).toISOString();
    const { count } = await supabase.from("photos")
      .select("id", { count: "exact", head: true })
      .eq("user_id", u.id).gte("uploaded_at", dayAgo);
    if ((count ?? 0) >= 1) return json({ error: "rate_limited" }, 429);

    // Reject oversized bodies before buffering the whole multipart payload.
    const declared = Number(req.headers.get("content-length") || "0");
    if (declared > 21 * 1024 * 1024) return json({ error: "too_large" }, 413);

    const form = await req.formData();
    const file = form.get("file") as File | null;
    if (!file) return json({ error: "no_file" }, 400);
    if (file.size > 20 * 1024 * 1024) return json({ error: "too_large" }, 413);

    const buf = new Uint8Array(await file.arrayBuffer());
    const image = sniffImage(buf);
    if (!image) return json({ error: "bad_image" }, 400);
    const { mime, ext } = image;
    const b64 = toBase64(buf);

    // L2: Gemini moderation (upload only queues; daily selection judges fail-closed).
    let verdict;
    try {
      verdict = await moderate(b64, mime);
    } catch (err) {
      console.error("[upload] Moderation crashed:", err);
      return json({ error: "moderation_failed", reason: "The AI moderation service is currently unavailable. Please try again later." }, 500);
    }

    if (!verdict.safe) {
      await addStrike(u.id, "upload_moderation_flag", verdict);
      return json({ error: "flagged", reason: verdict.reason || "Inappropriate content detected." }, 422);
    }

    const uuid = crypto.randomUUID();
    const path = `submissions/${u.id}/${uuid}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from(STORAGE_BUCKET).upload(path, buf, { contentType: mime });
    if (upErr) {
      console.error("[upload] storage:", upErr.message);
      return json({ error: "storage_failed" }, 500);
    }

    const handle = u.raw.username || u.raw.handle || u.raw.name || u.raw.display_name || null;
    const { data: row, error: insErr } = await supabase.from("photos")
      .insert({ user_id: u.id, storage_path: path, status: "pending", moderation: verdict, handle })
      .select().single();
    if (insErr) {
      console.error("[upload] db:", insErr.message);
      return json({ error: "db_failed" }, 500);
    }

    return json({ ok: true, id: row.id, status: "pending" });
  } catch (e) {
    console.error("[photoday-upload]", e);
    return json({ error: "internal" }, 500);
  }
});

function toBase64(buf: Uint8Array): string {
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}