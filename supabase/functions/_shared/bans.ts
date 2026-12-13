// SkyLab — existing worker ban adapter.
// Source of truth for bans is the existing worker; we only mirror.
// Fail-open on the ban check (never deny a legit upload because the
// ban service is down). Fail-soft on strikes (log, keep going).

const WORKER = Deno.env.get("BAN_WORKER_URL");
const TOKEN  = Deno.env.get("BAN_WORKER_TOKEN");

export type BanCheck = { banned: boolean; strikes: number; until: string | null };
export type StrikeResult = { ok: boolean; banned: boolean; until: string | null };

export async function checkBan(userId: string): Promise<BanCheck> {
  if (!WORKER || !TOKEN) {
    console.warn("bans: worker not configured, failing open");
    return { banned: false, strikes: 0, until: null };
  }
  try {
    const r = await fetch(
      `${WORKER}/bans/check?user_id=${encodeURIComponent(userId)}`,
      { headers: { authorization: `Bearer ${TOKEN}` } },
    );
    if (!r.ok) {
      console.warn(`bans: check failed (${r.status}), failing open`);
      return { banned: false, strikes: 0, until: null };
    }
    return (await r.json()) as BanCheck;
  } catch (e) {
    console.warn("bans: check error, failing open", e);
    return { banned: false, strikes: 0, until: null };
  }
}

export async function addStrike(
  userId: string,
  reason: string,
  evidence: Record<string, unknown>,
): Promise<StrikeResult> {
  if (!WORKER || !TOKEN) {
    console.warn("bans: worker not configured, strike not recorded");
    return { ok: false, banned: false, until: null };
  }
  try {
    const r = await fetch(`${WORKER}/bans/strike`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ user_id: userId, reason, evidence }),
    });
    if (!r.ok) {
      console.error(`bans: strike failed (${r.status})`);
      return { ok: false, banned: false, until: null };
    }
    return (await r.json()) as StrikeResult;
  } catch (e) {
    console.error("bans: strike error", e);
    return { ok: false, banned: false, until: null };
  }
}