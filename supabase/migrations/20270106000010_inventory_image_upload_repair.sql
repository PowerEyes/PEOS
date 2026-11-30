-- Forward repair for inventory image uploads.
--
-- Product/lens photos were covered only by the original baseline policies. If
-- those policies were renamed, replaced or never applied to an environment,
-- client uploads failed with an opaque row-level-security error and the image
-- drawer had no useful feedback. Recreate the four policies idempotently and
-- make the public bucket explicit.

insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = true;

drop policy if exists pimg_read on storage.objects;
create policy pimg_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'product-images');

drop policy if exists pimg_write on storage.objects;
create policy pimg_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = public.current_org()::text
  );

drop policy if exists pimg_upd on storage.objects;
create policy pimg_upd on storage.objects
  for update to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = public.current_org()::text
  )
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = public.current_org()::text
  );

drop policy if exists pimg_del on storage.objects;
create policy pimg_del on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = public.current_org()::text
  );

-- Table-level grants are the Supabase default, but restore them explicitly so
-- a hardening migration that narrowed storage.objects cannot silently break
-- product photography again. Policies above still enforce org scoping.
grant select on storage.objects to anon, authenticated;
grant insert, update, delete on storage.objects to authenticated;
