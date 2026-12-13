// Single Gemini client used by both moderation (L2) and judge (L3).

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
const URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent`;

type SafetySettings = Array<{ category: string; threshold: string }>;

const SAFETY: SafetySettings = [
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
];

async function callGemini(prompt: string, b64: string, mime: string, json: boolean) {
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY missing");
  const r = await fetch(`${URL}?key=${GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [
        { text: prompt },
        { inlineData: { mimeType: mime, data: b64 } },
      ]}],
      safetySettings: SAFETY,
      generationConfig: {
        temperature: 0,
        responseMimeType: json ? "application/json" : "text/plain",
      },
    }),
  });
  if (!r.ok) throw new Error(`gemini ${r.status}`);
  return await r.json();
}

// ---- L2: safe-for-a-family-friendly-app? ----
export type ModerationVerdict = { safe: boolean; reason: string };

export async function moderate(b64: string, mime: string): Promise<ModerationVerdict> {
  // Tighter prompt: less likely to hallucinate bad things in clouds or night skies
  const prompt = `You are an automated moderator for a weather app. Analyze this image.
Return ONLY JSON: {"safe":bool,"reason":str}
Set "safe" to false ONLY if the image clearly contains explicit nudity, sexual acts, gore, or hate symbols. 
Do not flag standard weather photography, night skies, clouds, landscapes, or silhouettes.`;
  
  try {
    const j = await callGemini(prompt, b64, mime, true);
    
    const finish = j?.candidates?.[0]?.finishReason;
    if (finish === "SAFETY" || finish === "BLOCKLIST" || finish === "PROHIBITED_CONTENT") {
      console.log(`[gemini:moderate] Blocked by Google API: ${finish}`);
      return { safe: false, reason: `blocked_${finish}` };
    }
    
    const text = j?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    const parsed = JSON.parse(text);
    
    // Log the exact verdict so you can see it in Supabase logs
    console.log(`[gemini:moderate] Verdict: safe=${parsed.safe}, reason="${parsed.reason}"`);
    
    return { safe: Boolean(parsed.safe), reason: String(parsed.reason || "flagged_by_ai") };
  } catch (e) {
    console.error("[gemini:moderate] API FAILED:", e);
    throw new Error("Moderation service unavailable");
  }
}

// ---- L3: is this a sky photo + quality >= 5? ----
export type JudgeVerdict = { safe: boolean; weather_relevant: boolean; quality: number; reason: string };

export async function judge(b64: string, mime: string): Promise<JudgeVerdict> {
  const prompt = `You are a content and quality judge for a weather-education app.
Return ONLY valid JSON: {"safe":bool,"weather_relevant":bool,"quality":0-10,"reason":str}
Reject (safe=false) for: nudity, sexual content, gore, hate symbols, minors.
Reject (weather_relevant=false) for: photos where the sky/atmosphere is not the subject.
"quality" = composition, legibility of the atmospheric feature, originality.`;
  try {
    const j = await callGemini(prompt, b64, mime, true);
    const text = j?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    const p = JSON.parse(text);
    return {
      safe: Boolean(p.safe),
      weather_relevant: Boolean(p.weather_relevant),
      quality: Math.max(0, Math.min(10, Number(p.quality) || 0)),
      reason: String(p.reason || ""),
    };
  } catch (e) {
    console.error("[gemini:judge]", e);
    return { safe: false, weather_relevant: false, quality: 0, reason: "judge_error" };
  }
}