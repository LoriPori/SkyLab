import { json } from "../_shared/http.ts";
import { supabase } from "../_shared/supabase.ts";

const CATEGORIES = ["Weather","Meteorological phenomena","Clouds","Storms","Atmospheric optics","Precipitation","Wind"];
const LICENSE_OK = /^(CC0|Public[\s-]?domain|CC[\s-]BY([\s-]SA)?([\s-]v?\d+(\.\d+)?)?)$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const cat = CATEGORIES[Math.floor(Date.now() / 86400_000) % CATEGORIES.length];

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
    console.error("[wikimedia] fetch threw:", e);
    return json({ ok: false, error: "commons_fetch_threw" }, 502);
  }
  if (!r.ok) return json({ ok: false, error: "commons_" + r.status }, 502);

  const body = await r.json();
  const pages = Object.values(body?.query?.pages ?? {}) as any[];
  
  let added = 0, skipped_license = 0, skipped_nourl = 0, skipped_lowres = 0;

  // Check up to 20 images to find 7 good ones
  for (const page of pages.slice(0, 20)) {
    if (page.missing !== undefined || page.invalid !== undefined) continue;
    const info = page.imageinfo?.[0];
    
    // 1. Must have a URL
    if (!info || !info.url) { skipped_nourl++; continue; }
    
    // 2. Must be at least 1200px wide
    if (!info.width || info.width < 1200) { skipped_lowres++; continue; }
    
    // 3. Must have a valid license
    const meta = info.extmetadata || {};
    const lic = String(meta.LicenseShortName?.value || "");
    if (!LICENSE_OK.test(lic)) { skipped_license++; continue; }

    const { error: insErr } = await supabase.from("wikimedia_cache").insert({
      page_id: String(page.pageid), title: page.title,
      artist: strip(meta.Artist?.value || ""),
      description: strip(meta.ImageDescription?.value || "").split(".")[0] || page.title,
      license: lic, license_url: meta.LicenseUrl?.value || "",
      page_url: info.descriptionurl, thumb_url: info.thumburl || info.url, full_url: info.url,
    });
    if (!insErr) added++;
    
    if (added >= 7) break; // Stop once we have 7 good ones
  }

  console.log(`[wikimedia] added=${added} lowres=${skipped_lowres} license=${skipped_license}`);
  return json({ ok: true, category: cat, added, skipped_lowres, skipped_license });
});

function strip(s: string): string { return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }