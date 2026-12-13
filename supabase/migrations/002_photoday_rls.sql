begin;

alter table photos           enable row level security;
alter table daily_photos     enable row level security;
alter table photo_reports    enable row level security;
alter table moderation_log   enable row level security;
alter table wikimedia_cache  enable row level security;
alter table photoday_users   enable row level security;

-- All reads/writes go through the service role in Edge Functions.
-- Public read of daily_photos for the archive page:
drop policy if exists "daily_photos_public_read" on daily_photos;
create policy "daily_photos_public_read" on daily_photos for select using (true);

-- Storage bucket "photo-of-day" — create it in the dashboard as PRIVATE.
drop policy if exists "photoday_daily_public_read" on storage.objects;
create policy "photoday_daily_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'photo-of-day' and (storage.foldername(name))[1] = 'daily');

commit;