export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders },
  });
}

async function sha256Bytes(s: string): Promise<Uint8Array> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return new Uint8Array(d);
}

// Constant-time comparison (hash both sides first so lengths always match).
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}

// Scheduled/admin functions (cleanup, daily selection, Wikimedia cache) must present the
// shared CRON_SECRET header. Fail closed when the secret is not configured, so an
// unconfigured deployment can never run admin work for anonymous callers.
export async function requireCron(req: Request): Promise<Response | null> {
  const secret = Deno.env.get("CRON_SECRET") || "";
  if (!secret) {
    console.error("[cron] CRON_SECRET is not configured — refusing to run");
    return json({ error: "not_configured" }, 503);
  }
  const got = req.headers.get("x-cron-secret") || "";
  if (!got || !(await safeEqual(got, secret))) {
    return json({ error: "unauthorized" }, 401);
  }
  return null;
}

const AUTH_WORKER = Deno.env.get("AUTH_WORKER_URL") || "";

// Validates Authorization header against the existing Cloudflare worker.
export async function requireUser(req: Request): Promise<{ id: string; raw: any } | null> {
  const auth = req.headers.get("authorization");
  if (!auth) return null;
  if (!AUTH_WORKER) return null;
  
  try {
    const r = await fetch(`${AUTH_WORKER}/api/auth/me`, { 
      headers: { 
        authorization: auth,
        origin: 'https://loripori.github.io' // <--- FIX: Bypass the worker's CORS block
      } 
    });
    if (!r.ok) {
      const errBody = await r.text();
      console.error(`[auth] Worker rejected with ${r.status}:`, errBody);
      return null;
    }
    const body = await r.json();
    const user = body.user || body;
    const id = user && (user.id || user.uid || user.user_id || user.username);
    return id ? { id: String(id), raw: user } : null;
  } catch (e) {
    console.error("[auth] Fetch failed:", e);
    return null;
  }

}