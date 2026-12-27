# Paste-ready prompt for Claude — 45 s voiceover script

Copy everything between the `---` lines and paste it into Claude (with
`docs/release-v1.2.1-video-brief.md` attached or pasted as context).

---

You are a professional voiceover scriptwriter for a ~45-second official release
video for **SkyLab**, a personal weather web app. I will paste your output
directly into ElevenLabs, so I need a **spoken script only** — no stage
directions, no on-screen text labels, no markdown formatting, no commentary.

## Context

Read the attached brief (`docs/release-v1.2.1-video-brief.md`) as the single
source of truth for what SkyLab actually is and what shipped in v1.2.1. In
particular:
- The app's intention is **to explain the sky, not only show it**. Tagline:
  **"SkyLab — the sky, explained."**
- v1.2.1 shipped: daily 24 h / 48 h forecast for 19 Portuguese stations with a
  30-day same-hour bias correction, public 30-day verification against raw GFS,
  additive 80 % / 90 % conformal intervals, 31-member GEFS ensemble, radar and
  nowcast, the Horizon landing with a live terminal and sky-explained facts,
  Photo of the Day, bilingual Terms, offline preference sync, open data lineage.
- The shipped point forecast is SkyCAST v1.0.0. The stronger C4 model is
  **still in live confirmation shadow — NOT shipped**. Never say the AI model is
  live or that it is the forecast people see.
- Do not claim IPMA API access, proprietary hourly data, GPU acceleration, or
  perfect prediction. Do not invent accuracy numbers. Allowed specific numbers:
  19 stations, 24 h / 48 h, 30-day bias, 31 ensemble members, 80 % / 90 %
  intervals, v1.2.1.

## Timing and structure

Write for **45 seconds total** at a warm, unhurried pace (~140–150 wpm):
**about 100–110 spoken words**, leaving the last 3–4 seconds silent for the
final on-screen tagline. Follow this six-beat arc (timings are approximate):

1. **0:00–0:10 — Intro / curiosity hook** (~22 words): open with a sentence
   that makes the viewer curious and frames SkyLab as explaining the sky rather
   than merely displaying it; confident and welcoming, never attacking
   competitors. End the beat by introducing the name "SkyLab".
2. **0:10–0:19 — Forecast that checks itself** (~22 words): 19 stations,
   24/48 h, 30-day error correction, publicly scored against raw GFS.
3. **0:19–0:27 — The whole atmosphere** (~20 words): 31 ensemble members,
   radar, chance of rain, uncertainty as part of the story.
4. **0:27–0:35 — Field almanac** (~20 words): Horizon landing, terminal,
   atmospheric science, Photo of the Day, made for curiosity.
5. **0:35–0:40 — Trust** (~12 words): open data, public scores, honest about
   what is shipped and what is still being tested.
6. **0:40–0:45 — Outro** (5 words): exactly **"SkyLab. The sky, explained."**
   spoken calmly, then silence.

## Style

- Warm, curious, intelligent, slightly poetic; short sentences; concrete nouns
  (stations, radar echoes, pressure, photographs) rather than marketing jargon.
- No exclamation marks, no "revolutionary", "game-changing", "powered by AI",
  "most accurate", or comparisons to named competitors.
- Contractions are fine ("doesn't", "it's") for natural speech.
- Write phonetically clean text (avoid acronyms that ElevenLabs might misread;
  spell out "G-F-S" if needed, or say "raw global forecast" instead).

## Output format

Return **exactly two things**:

1. A single plain-text block containing ONLY the spoken words, with blank lines
   between the six beats and `[0:00–0:10]` style timing markers on their own
   lines — nothing else inside the block, so I can paste it straight into
   ElevenLabs (I will delete the timing markers if the editor requires it).
2. Below that, a short "Voice direction" note (2–3 lines): recommended
   ElevenLabs voice character, speaking pace, and where to leave pauses.

Do not include a split screenplay, visual cues, or alternative versions unless
I ask.
