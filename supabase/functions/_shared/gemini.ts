const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
const URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent`;

const SAFETY = [
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_ONLY_HIGH" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_ONLY_HIGH" },
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_ONLY_HIGH" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_ONLY_HIGH" },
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
  if (!r.ok) {
    const errText = await r.text();
    console.error(`[gemini] HTTP ${r.status}:`, errText.slice(0, 500));
    throw new Error(`gemini_${r.status}`);
  }
  return await r.json();
}

export type ModerationVerdict = { safe: boolean; reason: string };

export async function moderate(b64: string, mime: string): Promise<ModerationVerdict> {
  const prompt = `You are an automated moderator for a family-friendly weather and sky photography app.
Analyze this image and return ONLY valid JSON: {"safe":bool,"reason":str}

Set "safe" to true for: clouds, storms, rain, sunsets, night skies, stars, landscapes, buildings, silhouettes, or any normal outdoor weather photography. 
Set "safe" to false ONLY if the image clearly contains: explicit nudity, sexual acts, gore/blood, or hate symbols. 
If you are unsure, default to safe=true. Do not hallucinate inappropriate content in dark clouds or night skies.`;
  
  try {
    const j = await callGemini(prompt, b64, mime, true);
    const candidate = j?.candidates?.[0];
    const finish = candidate?.finishReason;
    
    if (finish === "SAFETY" || finish === "BLOCKLIST" || finish === "PROHIBITED_CONTENT") {
      console.log(`[gemini] Blocked by Google: ${finish}`);
      return { safe: false, reason: "blocked_by_google" };
    }
    
    let text = candidate?.content?.parts?.[0]?.text ?? "";
    // Strip markdown code fences if Gemini wraps the JSON
    text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    
    if (!text) {
      console.error("[gemini] Empty response. Raw:", JSON.stringify(j).slice(0, 500));
      return { safe: true, reason: "empty_response_fallback" };
    }
    
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      console.error("[gemini] JSON parse failed. Text was:", text.slice(0, 300));
      return { safe: true, reason: "parse_error_fallback" };
    }
    
    console.log(`[gemini] verdict: safe=${parsed.safe}, reason="${parsed.reason}"`);
    return { safe: Boolean(parsed.safe), reason: String(parsed.reason || "ok") };
  } catch (e: any) {
    console.error("[gemini] Crash:", e.message);
    // Fail-open only means "queue for daily selection" (no strike). The selection
    // judge fails closed, so unreviewed uploads are never published.
    return { safe: true, reason: "api_error_fallback" };
  }
}

export type JudgeVerdict = {
  safe: boolean;
  weather_relevant: boolean;
  quality: number;
  reason: string;
  // true = the judge could not run; never publish, and never penalise the user.
  error?: boolean;
};

export async function judge(b64: string, mime: string): Promise<JudgeVerdict> {
  const prompt = `You are a content and quality judge for a weather-education app.
Return ONLY valid JSON: {"safe":bool,"weather_relevant":bool,"quality":0-10,"reason":str}
Reject (safe=false) for: nudity, sexual content, gore, hate symbols, minors.
Reject (weather_relevant=false) for: photos where the sky/atmosphere is not the subject.
"quality" = composition, legibility of the atmospheric feature, originality.`;
  try {
    const j = await callGemini(prompt, b64, mime, true);
    const candidate = j?.candidates?.[0];
    const finish = candidate?.finishReason;
    if (finish === "SAFETY" || finish === "BLOCKLIST" || finish === "PROHIBITED_CONTENT") {
      return { safe: false, weather_relevant: true, quality: 0, reason: "blocked_by_google" };
    }
    let text = candidate?.content?.parts?.[0]?.text ?? "{}";
    text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    if (!text) {
      return { safe: false, weather_relevant: false, quality: 0, reason: "empty_response_fallback", error: true };
    }
    const p = JSON.parse(text);
    return {
      safe: Boolean(p.safe),
      weather_relevant: Boolean(p.weather_relevant),
      quality: Math.max(0, Math.min(10, Number(p.quality) || 0)),
      reason: String(p.reason || ""),
    };
  } catch (e) {
    console.error("[gemini:judge] Crash:", e);
    // Fail closed for publishing: an unreviewed photo must never become today's pick.
    // The caller checks `error` and skips it without rejecting or striking the user.
    return { safe: false, weather_relevant: false, quality: 0, reason: "judge_error_fallback", error: true };
  }
}