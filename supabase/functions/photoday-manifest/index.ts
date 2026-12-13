import { corsHeaders, json } from "../_shared/http.ts";
import { supabase, STORAGE_BUCKET } from "../_shared/supabase.ts";

const PROJECT_URL = Deno.env.get("PROJECT_URL")!;
const publicUrl = (path: string) =>
  `${PROJECT_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${path}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "method" }, 405);

  const { data: rows } = await supabase.from("daily_photos")
    .select("*").order("date", { ascending: false }).limit(30);

  if (!rows || rows.length === 0) {
    return json({ version: 1, today: null, wikimedia: null, archive: [] });
  }

  const latest = rows[0];
  // ADD CACHE BUSTER HERE: ?v=timestamp
  const mediaUrl = `${publicUrl(`daily/${latest.date}.webp`)}?v=${new Date(latest.chosen_at).getTime()}`;

  let handle: string | null = null;
  let uploadedAt: string | null = null;
  if (latest.source === "user" && latest.photo_id) {
    const { data: photo } = await supabase.from("photos")
      .select("handle, uploaded_at").eq("id", latest.photo_id).maybeSingle();
    handle = photo?.handle ?? null;
    uploadedAt = photo?.uploaded_at ?? null;
  }

  const today = {
    date: latest.date,
    source: latest.source,
    photo_id: latest.photo_id || null,
    media: { full: mediaUrl, thumb: mediaUrl },
    credit: latest.source === "user"
      ? { kind: "user", handle: handle || "Anonymous", uploaded_at: uploadedAt }
      : null,
    wikimedia: latest.source === "wikimedia" ? {
      artist: latest.wm_artist,
      description: latest.wm_description,
      license: latest.wm_license,
      license_url: latest.wm_license_url,
      page_url: latest.wm_page_url,
      thumb_url: latest.wm_thumb_url,
      full_url: latest.wm_full_url,
    } : null,
  };

  const archive = rows.slice(1).map(r => ({
    date: r.date,
    thumb: `${publicUrl(`daily/${r.date}.webp`)}?v=${new Date(r.chosen_at).getTime()}`,
    title: r.source === "wikimedia" ? (r.wm_description || r.wm_title || "") : "User photo",
  }));

  return json({ version: 1, today, wikimedia: today.wikimedia, archive });
});