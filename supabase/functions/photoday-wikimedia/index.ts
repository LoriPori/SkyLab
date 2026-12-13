import { json } from "../_shared/http.ts";
import { supabase } from "../_shared/supabase.ts";

const CATEGORIES = ["Weather","Meteorological phenomena","Clouds","Storms","Atmospheric optics","Precipitation","Wind","Sunset","Sunrise","Sky"];
const LICENSE_OK = /^(CC0|Public[\s-]?domain|CC[\s-]BY([\s-]SA)?([\s-]v?\d+(\.\d+)?)?)$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  
  // Pick a RANDOM category every time it runs
  const cat = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];

  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query", generator: "categorymembers", gcmtitle: `Category:${cat}`,
    gcmtype: "file", gcmlimit: "50", prop: "imageinfo",
    iiprop: "url|extmetadata|dimensions", iiurlwidth: "1600", format: "json",
  }).toString();

  const ua = Deno.env.get("WIKIMEDIA_USER_AGENT") || "SkyLabBot/1.0 (contact@skylab.dev)";
  let r: Response;
  try {
    r = await fetch(url.toString(), { headers: { "User-Agent": ua, "Accept": "application/json" } });
  } catch (e) {
    return json({ ok: false, error: "commons_fetch_threw" }, 502);
  }
  if (!r.ok) return json({ ok: false, error: "commons_" + r.status }, 502);

  const body = await r.json();
  const pages = Object.values(body?.query?.pages ?? {}) as any[];
  
  let added = 0, skipped_lowres = 0;

  // Check up to 30 images to find 7 good ones
  for (const page of pages.slice(0, 30)) {
    if (page.missing !== undefined || page.invalid !== undefined) continue;
    const info = page.imageinfo?.[0];
    
    if (!info || !info.url) continue;
    if (!info.width || info.width < 1200) { skipped_lowres++; continue; }
    
    const meta = info.extmetadata || {};
    const lic = String(meta.LicenseShortName?.value || "");
    if (!LICENSE_OK.test(lic)) continue;

    // Skip if we already have it
    const { data: exists } = await supabase.from("wikimedia_cache").select("id").eq("page_id", String(page.pageid)).maybeSingle();
    if (exists) continue;

    await supabase.from("wikimedia_cache").insert({
      page_id: String(page.pageid), title: page.title,
      artist: strip(meta.Artist?.value || ""),
      description: strip(meta.ImageDescription?.value || "").split(".")[0] || page.title,
      license: lic, license_url: meta.LicenseUrl?.value || "",
      page_url: info.descriptionurl, thumb_url: info.thumburl || info.url, full_url: info.url,
    });
    added++;
    if (added >= 7) break;
  }

  console.log(`[wikimedia] cat=${cat} added=${added} skipped_lowres=${skipped_lowres}`);
  return json({ ok: true, category: cat, added, skipped_lowres });
});

function strip(s: string): string { return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }