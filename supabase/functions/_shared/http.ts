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