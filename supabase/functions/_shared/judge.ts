// SkyLab — vision judge for daily selection.
// Primary: gpt-4o-mini. Fallback: gemini-1.5-flash.
// Returns strict JSON; never throws.

import { OpenAI } from "https://esm.sh/openai@4";

const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");

const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;

export type JudgeVerdict = {
  safe: boolean;
  weather_relevant: boolean;
  quality: number;
  reason: string;
};

const PROMPT = `You are a content and quality judge for a weather-education app.
Return ONLY valid JSON:
{"safe":bool,"weather_relevant":bool,"quality":0-10,"reason":str}

Reject (safe=false) for: nudity, sexual content, gore, hate symbols, minors.
Reject (weather_relevant=false) for: photos where the sky/atmosphere is not the subject.
"quality" = composition, legibility of the atmospheric feature, originality.
Do not explain outside the JSON.`;

export async function judgeImage(imageUrl: string): Promise<JudgeVerdict> {
  if (openai) {
    try {
      const r = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: "Judge this image." },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
        response_format: { type: "json_object" },
        max_tokens: 200,
        temperature: 0,
      });
      const raw = r.choices[0]?.message?.content ?? "{}";
      return normalizeVerdict(JSON.parse(raw));
    } catch (e) {
      console.error("judge: gpt-4o-mini failed", e);
    }
  }
  if (GEMINI_API_KEY) return judgeGemini(imageUrl);
  console.error("judge: no provider available");
  return { safe: false, weather_relevant: false, quality: 0, reason: "no_provider" };
}

async function judgeGemini(imageUrl: string): Promise<JudgeVerdict> {
  try {
    const imgRes = await fetch(imageUrl);
    const buf = new Uint8Array(await imgRes.arrayBuffer());
    const mime = imgRes.headers.get("content-type") ?? "image/webp";
    const b64 = toBase64(buf);

    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: PROMPT },
              { inlineData: { mimeType: mime, data: b64 } },
            ],
          }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
      },
    );
    if (!r.ok) throw new Error(`gemini ${r.status}`);
    const j = await r.json();
    const raw = j.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    return normalizeVerdict(JSON.parse(raw));
  } catch (e) {
    console.error("judge: gemini failed", e);
    return { safe: false, weather_relevant: false, quality: 0, reason: "judge_error" };
  }
}

function normalizeVerdict(v: any): JudgeVerdict {
  return {
    safe: Boolean(v.safe),
    weather_relevant: Boolean(v.weather_relevant),
    quality: Math.max(0, Math.min(10, Number(v.quality) || 0)),
    reason: String(v.reason ?? ""),
  };
}

// Chunked base64 — avoids "Maximum call stack size exceeded" on large images.
function toBase64(buf: Uint8Array): string {
  let s = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) {
    s += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  }
  return btoa(s);
}