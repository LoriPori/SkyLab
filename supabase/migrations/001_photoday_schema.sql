begin;

create extension if not exists pgcrypto;

do $$ begin
  create type photo_status as enum ('pending','approved','rejected','displayed','flagged','deleted');
exception when duplicate_object then null;
end $$;

-- NOTE: user_id is TEXT, not UUID, no FK. Auth lives in Cloudflare, not Supabase.
create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  storage_path text not null,
  uploaded_at timestamptz not null default now(),
  status photo_status not null default 'pending',
  moderation jsonb,
  judge jsonb,
  handle text,
  report_count int not null default 0,
  display_date date,
  purge_after timestamptz
);

create table if not exists daily_photos (
  date date primary key,
  source text not null check (source in ('user','wikimedia')),
  photo_id uuid references photos(id),
  wm_page_id text, wm_title text, wm_artist text, wm_description text,
  wm_license text, wm_license_url text, wm_page_url text,
  wm_thumb_url text, wm_full_url text,
  chosen_at timestamptz not null default now()
);

create table if not exists photo_reports (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid references photos(id) on delete cascade not null,
  reporter_id text not null,
  reason text not null check (reason in ('nsfw','not_weather','spam','copyright','other')),
  created_at timestamptz not null default now(),
  unique(photo_id, reporter_id)
);

create table if not exists moderation_log (
  id bigserial primary key,
  photo_id uuid references photos(id) on delete cascade,
  stage text, model text, verdict jsonb,
  created_at timestamptz not null default now()
);

create table if not exists wikimedia_cache (
  id uuid primary key default gen_random_uuid(),
  fetched_at timestamptz not null default now(),
  page_id text, title text, artist text, description text,
  license text, license_url text, page_url text,
  thumb_url text, full_url text, used_on date
);

-- NEW: ban system (replaces the plan's worker integration).
create table if not exists photoday_users (
  user_id text primary key,
  first_seen_at timestamptz not null default now(),
  strike_count int not null default 0,
  banned_until timestamptz,
  last_strike_at timestamptz,
  reasons jsonb not null default '[]'::jsonb
);

create index if not exists photos_status_display_idx on photos (status, display_date);
create index if not exists photos_user_idx on photos (user_id, uploaded_at desc);
create index if not exists wikimedia_cache_fetched_used_idx on wikimedia_cache (fetched_at, used_on);
create index if not exists photo_reports_photo_idx on photo_reports (photo_id);

commit;