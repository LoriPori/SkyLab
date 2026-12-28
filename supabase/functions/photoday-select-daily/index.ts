import { json, requireCron } from "../_shared/http.ts";
import { supabase, STORAGE_BUCKET } from "../_shared/supabase.ts";
import { judge } from "../_shared/gemini.ts";
import { addStrike } from "../_shared/strikes.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const denied = await requireCron(req);
  if (denied) return denied;
  const today = new Date().toISOString().slice(0, 10);

  const { data: existing } = await supabase.from("daily_photos")
    .select("*").eq("date", today).maybeSingle();
  if (existing) return json({ ok: true, skipped: true, data: existing });

  const thirtyAgo = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data: photos } = await supabase.from("photos")
    .select("id, user_id, storage_path, status")
    .in("status", ["pending", "approved"]).gte("uploaded_at", thirtyAgo).limit(100);

  if (!photos || photos.length === 0) return await fallback(today);

  const queue = shuffle(photos).slice(0, 10);
  for (const p of queue) {
    const { data: signed } = await supabase.storage
      .from(STORAGE_BUCKET).createSignedUrl(p.storage_path, 300);
    if (!signed) continue;

    const buf = await (await fetch(signed.signedUrl)).arrayBuffer();
    const b64 = toBase64(new Uint8Array(buf));
    const mime = p.storage_path.endsWith(".png") ? "image/png"
      : p.storage_path.endsWith(".jpg") ? "image/jpeg" : "image/webp";
    const verdict = await judge(b64, mime);
    // Judge unavailable: skip this candidate without rejecting the photo or
    // striking the user; try the next one or fall back to Wikimedia.
    if (verdict.error) {
      console.error("[select] judge unavailable for", p.id, verdict.reason);
      continue;
    }

    await supabase.from("moderation_log")
      .insert({ photo_id: p.id, stage: "select", model: "gemini-1.5-flash", verdict });

    const ok = verdict.safe && verdict.weather_relevant && verdict.quality >= 5;
    if (!ok) {
      await supabase.from("photos").update({ status: "rejected", judge: verdict }).eq("id", p.id);
      await addStrike(p.user_id, "judge_reject", verdict);
      continue;
    }

    const { data: fileData } = await supabase.storage.from(STORAGE_BUCKET).download(p.storage_path);
    if (!fileData) continue;
    const dailyPath = `daily/${today}.webp`;
    await supabase.storage.from(STORAGE_BUCKET)
      .upload(dailyPath, fileData, { contentType: "image/webp", upsert: true });

    const { data: daily } = await supabase.from("daily_photos")
      .insert({ date: today, source: "user", photo_id: p.id }).select().single();
    await supabase.from("photos").update({ status: "displayed", display_date: today }).eq("id", p.id);
    return json({ ok: true, source: "user", data: daily });
  }
  return await fallback(today);
});

async function fallback(today: string) {
  const { data: pick } = await supabase.from("wikimedia_cache")
    .select("*").is("used_on", null).order("fetched_at", { ascending: true }).limit(1).maybeSingle();
  if (!pick) return json({ ok: false, error: "no_wikimedia" }, 500);

  const r = await fetch(pick.full_url);
  if (!r.ok) return json({ ok: false, error: "wm_fetch_failed" }, 502);
  const buf = new Uint8Array(await r.arrayBuffer());
  const dailyPath = `daily/${today}.webp`;
  await supabase.storage.from(STORAGE_BUCKET)
    .upload(dailyPath, buf, { contentType: "image/webp", upsert: true });

  const { data: daily } = await supabase.from("daily_photos").insert({
    date: today, source: "wikimedia",
    wm_page_id: pick.page_id, wm_title: pick.title, wm_artist: pick.artist,
    wm_description: pick.description, wm_license: pick.license,
    wm_license_url: pick.license_url, wm_page_url: pick.page_url,
    wm_thumb_url: pick.thumb_url, wm_full_url: pick.full_url,
  }).select().single();
  await supabase.from("wikimedia_cache").update({ used_on: today }).eq("id", pick.id);
  return json({ ok: true, source: "wikimedia", data: daily });
}

function toBase64(buf: Uint8Array): string {
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
function secureRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error("maxExclusive must be a positive integer");
  }

  const range = 0x1_0000_0000; // 2^32
  const limit = Math.floor(range / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);

  while (true) {
    crypto.getRandomValues(buf);
    const x = buf[0];
    if (x < limit) return x % maxExclusive;
  }
}

function shuffle<T>(a: T[]): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}