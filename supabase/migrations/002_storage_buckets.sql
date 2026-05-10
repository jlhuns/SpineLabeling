-- Storage bucket setup
-- Run after creating the project in Supabase dashboard

insert into storage.buckets (id, name, public)
values
  ('spine-images', 'spine-images', true),
  ('spine-meshes', 'spine-meshes', true);

-- Allow public reads (images served to the viewer)
create policy "Public read images"
  on storage.objects for select
  using (bucket_id = 'spine-images');

create policy "Public read meshes"
  on storage.objects for select
  using (bucket_id = 'spine-meshes');

-- Allow authenticated uploads (or anon while auth is disabled)
create policy "Anon upload images"
  on storage.objects for insert
  with check (bucket_id = 'spine-images');

create policy "Anon upload meshes"
  on storage.objects for insert
  with check (bucket_id = 'spine-meshes');
