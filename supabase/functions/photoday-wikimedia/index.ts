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
    iiprop: "url|extmetadata", iiurlwidth: "800", format: "json",
  }).toString();

  const ua = Deno.env.get("WIKIMEDIA_USER_AGENT") || "SkyLabBot/1.0 (contact@skylab.dev)";
  let r: Response;
  try {
    r = await fetch(url.toString(), { headers: { "User-Agent": ua, "Accept": "application/json" } });
  } catch (e) {
    console.error("[wikimedia] fetch threw:", e);
    return json({ ok: false, error: "commons_fetch_threw", detail: String(e) }, 502);
  }
  if (!r.ok) {
    const body = await r.text().catch(() => "");
    console.error(`[wikimedia] commons ${r.status}: ${body.slice(0, 400)}`);
    return json({ ok: false, error: "commons_" + r.status, detail: body.slice(0, 400) }, 502);
  }

  const body = await r.json();
  const pages = Object.values(body?.query?.pages ?? {}) as any[];
  console.log(`[wikimedia] category="${cat}" pages_returned=${pages.length}`);
  console.log("[wikimedia] sample licenses:", JSON.stringify(pages.slice(0, 5).map(p => p.imageinfo?.[0]?.extmetadata?.LicenseShortName?.value ?? "?")));

  let added = 0, skipped_license = 0, skipped_nourl = 0, insert_errors = 0;
  for (const page of pages.slice(0, 7)) {
    if (page.missing !== undefined || page.invalid !== undefined) continue;
    const info = page.imageinfo?.[0];
    if (!info || !info.url) { skipped_nourl++; continue; }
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
    if (insErr) { console.error("[wikimedia] insert failed:", insErr.message); insert_errors++; }
    else added++;
  }
  console.log(`[wikimedia] added=${added} skipped_license=${skipped_license} skipped_nourl=${skipped_nourl} insert_errors=${insert_errors}`);

  const sevenAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
  const fourteenAgo = new Date(Date.now() - 14 * 86400_000).toISOString();
  await supabase.from("wikimedia_cache").delete().lt("fetched_at", sevenAgo).not("used_on", "is", null);
  await supabase.from("wikimedia_cache").delete().lt("fetched_at", fourteenAgo).is("used_on", null);

  return json({ ok: true, category: cat, added, skipped_license, skipped_nourl, insert_errors });
});

function strip(s: string): string { return s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }