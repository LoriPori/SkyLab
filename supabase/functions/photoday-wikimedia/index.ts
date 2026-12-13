import { json } from "../_shared/http.ts";
import { supabase } from "../_shared/supabase.ts";

const CATEGORIES = ["Weather","Meteorological phenomena","Clouds","Storms","Atmospheric optics","Precipitation","Wind"];
const LICENSE_OK = /^(CC0|Public domain|CC-BY(-SA)?(-[\d.]+)?)$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const cat = CATEGORIES[Math.floor(Date.now() / 86400_000) % CATEGORIES.length];

  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action:"query", generator:"categorymembers", gcmtitle:`Category:${cat}`,
    gcmtype:"file", gcmlimit:"50", prop:"imageinfo", iiprop:"url|extmetadata", format:"json",
  }).toString();

  const r = await fetch(url.toString(), {
    headers: { "User-Agent": Deno.env.get("WIKIMEDIA_USER_AGENT") || "SkyLabBot/1.0" },
  });
  if (!r.ok) return json({ ok: false, error: "commons " + r.status }, 502);
  const body = await r.json();
  const pages = Object.values(body?.query?.pages ?? {}) as any[];

  let added = 0;
  for (const page of pages.slice(0, 7)) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const meta = info.extmetadata || {};
    const lic = String(meta.LicenseShortName?.value || "");
    if (!LICENSE_OK.test(lic)) continue;
    await supabase.from("wikimedia_cache").insert({
      page_id: String(page.pageid), title: page.title,
      artist: strip(meta.Artist?.value || ""), description: strip(meta.ImageDescription?.value || "").split(".")[0],
      license: lic, license_url: meta.LicenseUrl?.value || "",
      page_url: info.descriptionurl, thumb_url: info.thumburl, full_url: info.url,
    });
    added++;
  }

  const sevenAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const fourteenAgo = new Date(Date.now() - 14 * 86400_000).toISOString();
  await supabase.from("wikimedia_cache").delete().lt("fetched_at", sevenAgo).not("used_on", "is", null);
  await supabase.from("wikimedia_cache").delete().lt("fetched_at", fourteenAgo).is("used_on", null);

  return json({ ok: true, category: cat, added });
});

function strip(s: string): string { return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }