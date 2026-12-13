import { json } from "../_shared/http.ts";
import { supabase } from "../_shared/supabase.ts";

const CATEGORIES = ["Clouds","Storms","Atmospheric optics","Weather","Sunset","Sky","Sunrise"];
const LICENSE_OK = /^(CC0|Public[\s-]?domain|CC[\s-]BY([\s-]SA)?([\s-]v?\d+(\.\d+)?)?)$/i;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  
  // Shuffle categories to try them in random order
  const shuffled = [...CATEGORIES].sort(() => Math.random() - 0.5);
  let total_added = 0;
  let tried = [];

  for (const cat of shuffled) {
    if (total_added >= 7) break;
    tried.push(cat);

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
      continue; // Try next category if network fails
    }
    if (!r.ok) continue;

    const body = await r.json();
    const pages = Object.values(body?.query?.pages ?? {}) as any[];
    
    for (const page of pages.slice(0, 40)) {
      if (page.missing !== undefined || page.invalid !== undefined) continue;
      const info = page.imageinfo?.[0];
      
      if (!info || !info.url) continue;
      if (!info.width || info.width < 1200) continue; // Must be high res
      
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
      total_added++;
      if (total_added >= 7) break;
    }
  }

  console.log(`[wikimedia] added=${total_added} tried=${tried.join(',')}`);
  return json({ ok: true, added: total_added, tried_categories: tried });
});

function strip(s: string): string { return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }