import { json } from "../_shared/http.ts";
import { supabase, STORAGE_BUCKET } from "../_shared/supabase.ts";
import { judge } from "../_shared/gemini.ts";
import { addStrike } from "../_shared/strikes.ts";

Deno.serve(async (req) => {
  const dbg: any = { step: "start" };
  try {
    if (req.method !== "POST") return new Response("method", { status: 405 });
    const today = new Date().toISOString().slice(0, 10);
    dbg.today = today;

    dbg.step = "check_existing";
    const exRes = await supabase.from("daily_photos").select("*").eq("date", today).limit(1);
    dbg.existing_error = exRes.error?.message ?? null;
    if (exRes.data && exRes.data.length) return json({ ok: true, skipped: true, data: exRes.data[0] });

    dbg.step = "query_photos";
    const thirtyAgo = new Date(Date.now() - 30 * 86400_000).toISOString();
    const phRes = await supabase.from("photos")
      .select("id, user_id, storage_path, status")
      .in("status", ["pending", "approved"]).gte("uploaded_at", thirtyAgo).limit(100);
    dbg.photos_error = phRes.error?.message ?? null;
    dbg.photos_count = phRes.data?.length ?? 0;
    const photos = phRes.data || [];

    if (photos.length === 0) { dbg.step = "fallback_empty_photos"; return await fallback(today, dbg); }

    dbg.step = "loop_judge";
    const queue = shuffle(photos).slice(0, 10);
    for (const p of queue) {
      const signedRes = await supabase.storage.from(STORAGE_BUCKET).createSignedUrl(p.storage_path, 300);
      if (signedRes.error || !signedRes.data) { dbg.last_signed_error = signedRes.error?.message; continue; }
      const buf = await (await fetch(signedRes.data.signedUrl)).arrayBuffer();
      const b64 = toBase64(new Uint8Array(buf));
      const verdict = await judge(b64, "image/webp");
      await supabase.from("moderation_log").insert({ photo_id: p.id, stage: "select", model: "gemini-1.5-flash", verdict });
      const ok = verdict.safe && verdict.weather_relevant && verdict.quality >= 5;
      if (!ok) {
        await supabase.from("photos").update({ status: "rejected", judge: verdict }).eq("id", p.id);
        await addStrike(p.user_id, "judge_reject", verdict);
        continue;
      }
      const dl = await supabase.storage.from(STORAGE_BUCKET).download(p.storage_path);
      if (dl.error || !dl.data) { dbg.last_download_error = dl.error?.message; continue; }
      const up = await supabase.storage.from(STORAGE_BUCKET)
        .upload(`daily/${today}.webp`, dl.data, { contentType: "image/webp", upsert: true });
      if (up.error) { dbg.last_upload_error = up.error.message; continue; }
      const ins = await supabase.from("daily_photos").insert({ date: today, source: "user", photo_id: p.id }).select().single();
      if (ins.error) { dbg.last_insert_error = ins.error.message; continue; }
      await supabase.from("photos").update({ status: "displayed", display_date: today }).eq("id", p.id);
      return json({ ok: true, source: "user", data: ins.data });
    }
    dbg.step = "fallback_after_rejects";
    return await fallback(today, dbg);
  } catch (e: any) {
    console.error("[select-daily] threw:", e);
    return json({ ok: false, error: "exception", message: String(e?.message || e), stack: String(e?.stack || "").slice(0, 1500), dbg }, 500);
  }
});

async function fallback(today: string, dbg: any) {
  dbg.step = "fallback_query";
  const wm = await supabase.from("wikimedia_cache")
    .select("*").is("used_on", null).order("fetched_at", { ascending: true }).limit(1);
  dbg.wikimedia_error = wm.error?.message ?? null;
  dbg.wikimedia_rows = wm.data?.length ?? 0;
  const pick = wm.data && wm.data[0];
  if (!pick) return json({ ok: false, error: "no_wikimedia", dbg }, 500);

  dbg.step = "fallback_fetch";
  const r = await fetch(pick.full_url);
  if (!r.ok) return json({ ok: false, error: "wm_fetch_failed", status: r.status, dbg }, 502);
  const buf = new Uint8Array(await r.arrayBuffer());

  dbg.step = "fallback_upload";
  const up = await supabase.storage.from(STORAGE_BUCKET)
    .upload(`daily/${today}.webp`, buf, { contentType: "image/webp", upsert: true });
  if (up.error) return json({ ok: false, error: "storage_upload_failed", detail: up.error.message, dbg }, 500);

  dbg.step = "fallback_insert";
  const ins = await supabase.from("daily_photos").insert({
    date: today, source: "wikimedia",
    wm_page_id: pick.page_id, wm_title: pick.title, wm_artist: pick.artist,
    wm_description: pick.description, wm_license: pick.license,
    wm_license_url: pick.license_url, wm_page_url: pick.page_url,
    wm_thumb_url: pick.thumb_url, wm_full_url: pick.full_url,
  }).select().single();
  if (ins.error) return json({ ok: false, error: "daily_insert_failed", detail: ins.error.message, dbg }, 500);

  await supabase.from("wikimedia_cache").update({ used_on: today }).eq("id", pick.id);
  return json({ ok: true, source: "wikimedia", data: ins.data });
}

function toBase64(buf: Uint8Array): string {
  let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
function shuffle<T>(a: T[]): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}