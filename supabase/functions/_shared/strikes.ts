// Supabase-backed strike system. Replaces the plan's worker integration.
// Ladder: 1st rejection → 24h block; 2nd → 7 days; 3rd → permanent.
import { supabase } from "./supabase.ts";

export type BanState = { banned: boolean; strikes: number; until: string | null };

export async function checkBan(userId: string): Promise<BanState> {
  const { data } = await supabase.from("photoday_users")
    .select("strike_count, banned_until").eq("user_id", userId).maybeSingle();
  if (!data) return { banned: false, strikes: 0, until: null };
  const until = data.banned_until;
  const banned = until === "infinity" || (until && new Date(until) > new Date());
  return { banned: !!banned, strikes: data.strike_count || 0, until };
}

export async function addStrike(userId: string, reason: string, evidence: unknown): Promise<BanState> {
  const { data } = await supabase.from("photoday_users")
    .select("strike_count, reasons").eq("user_id", userId).maybeSingle();
  const count = ((data?.strike_count as number) || 0) + 1;
  const reasons = Array.isArray(data?.reasons) ? data!.reasons : [];
  reasons.push({ at: new Date().toISOString(), reason, evidence });

  const until =
    count >= 3 ? "infinity"
    : count === 2 ? new Date(Date.now() + 7 * 86400_000).toISOString()
    : new Date(Date.now() + 86400_000).toISOString();

  await supabase.from("photoday_users").upsert({
    user_id: userId, strike_count: count, banned_until: until,
    last_strike_at: new Date().toISOString(), reasons,
  });
  return { banned: true, strikes: count, until };
}

export async function recordFirstSeen(userId: string): Promise<{ existed: boolean; first_seen_at: string }> {
  const { data } = await supabase.from("photoday_users")
    .select("first_seen_at").eq("user_id", userId).maybeSingle();
  if (data) return { existed: true, first_seen_at: data.first_seen_at };
  await supabase.from("photoday_users").insert({ user_id: userId });
  return { existed: false, first_seen_at: new Date().toISOString() };
}