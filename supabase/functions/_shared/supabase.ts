import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const supabase = createClient(
  Deno.env.get("PROJECT_URL")!,
  Deno.env.get("PROJECT_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export const STORAGE_BUCKET = "photo-of-day";