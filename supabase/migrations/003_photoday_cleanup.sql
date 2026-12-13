begin;

delete from photos where status = 'rejected';
delete from photos where status = 'pending' and uploaded_at < now() - interval '7 days';
delete from photos where status = 'approved' and uploaded_at < now() - interval '7 days';
delete from wikimedia_cache where fetched_at < now() - interval '7 days' and used_on is not null;
delete from wikimedia_cache where fetched_at < now() - interval '14 days' and used_on is null;

commit;