import { json, requireCron } from "../_shared/http.ts";
import { supabase } from "../_shared/supabase.ts";

const CATEGORIES = [
  "Clouds",
  "Storms",
  "Atmospheric optics",
  "Weather",
  "Sunset",
  "Sky",
  "Sunrise",
];

// Matches CC0, Public Domain, and CC BY / CC BY-SA (with optional version like 4.0 or v4.0)
const LICENSE_OK =
  /^(CC0|Public[\s-]?domain|CC[\s-]BY([\s-]SA)?([\s-]v?\d+(\.\d+)?)?)$/i;

interface WikimediaPage {
  pageid?: number;
  title?: string;
  missing?: string;
  invalid?: string;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    width?: number;
    extmetadata?: Record<string, { value?: unknown }>;
  }>;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("method", { status: 405 });
  }
  const denied = await requireCron(req);
  if (denied) return denied;

  const shuffled = [...CATEGORIES].sort(() => Math.random() - 0.5);
  let totalAdded = 0;
  const tried: string[] = [];

  for (const cat of shuffled) {
    if (totalAdded >= 7) break;
    tried.push(cat);

    const url = new URL("https://commons.wikimedia.org/w/api.php");
    url.search = new URLSearchParams({
      action: "query",
      generator: "categorymembers",
      gcmtitle: `Category:${cat}`,
      gcmtype: "file",
      gcmlimit: "50",
      prop: "imageinfo",
      iiprop: "url|extmetadata|dimensions",
      iiurlwidth: "1600",
      format: "json",
    }).toString();

    const ua =
      Deno.env.get("WIKIMEDIA_USER_AGENT") ||
      "SkyLabBot/1.0 (contact@skylab.dev)";

    let r: Response;
    try {
      r = await fetch(url.toString(), {
        headers: { "User-Agent": ua, Accept: "application/json" },
      });
    } catch {
      continue;
    }
    if (!r.ok) continue;

    const body = await r.json();
    const pages = Object.values(body?.query?.pages ?? {}) as WikimediaPage[];

    for (const page of pages.slice(0, 40)) {
      if (
        page.missing !== undefined ||
        page.invalid !== undefined ||
        page.pageid === undefined ||
        !page.title
      ) {
        continue;
      }

      const info = page.imageinfo?.[0];
      if (!info?.url || !info.width || info.width < 1200) continue;

      const meta = info.extmetadata ?? {};
      const lic = String(meta.LicenseShortName?.value ?? "");
      if (!LICENSE_OK.test(lic)) continue;

      const pageIdStr = String(page.pageid);
      const { data: exists, error: selectError } = await supabase
        .from("wikimedia_cache")
        .select("id")
        .eq("page_id", pageIdStr)
        .maybeSingle();

      if (selectError || exists) continue;

      const artist = strip(String(meta.Artist?.value ?? ""));
      const cleanedDesc = strip(String(meta.ImageDescription?.value ?? ""));
      const firstSentence = cleanedDesc.split(".")[0]?.trim();
      const description = firstSentence || page.title;

      const { error: insertError } = await supabase
        .from("wikimedia_cache")
        .insert({
          page_id: pageIdStr,
          title: page.title,
          artist,
          description,
          license: lic,
          license_url: String(meta.LicenseUrl?.value ?? ""),
          page_url: info.descriptionurl ?? "",
          thumb_url: info.thumburl || info.url,
          full_url: info.url,
        });

      if (insertError) {
        console.error(`[wikimedia] insert failed page_id=${pageIdStr}:`, insertError.message);
        continue;
      }

      totalAdded++;
      if (totalAdded >= 7) break;
    }
  }

  console.log(`[wikimedia] added=${totalAdded} tried=${tried.join(",")}`);
  return json({ ok: true, added: totalAdded, tried_categories: tried });
});

function strip(s: string): string {
  let current = s;
  let previous: string;

  do {
    previous = current;
    current = current.replace(/<[^>]*>/g, "");
  } while (current !== previous);

  return current.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
}
