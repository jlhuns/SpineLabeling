-- Grants for all roles on all tables
-- RLS is disabled for now (auth is low priority); re-enable in a later migration
-- when Supabase Auth is wired up.

grant usage on schema public to anon, authenticated, service_role;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;

grant all on all tables    in schema public to authenticated;
grant all on all sequences in schema public to authenticated;

grant select on all tables in schema public to anon;

-- Disable RLS on every table until auth is activated
alter table cases           disable row level security;
alter table case_images     disable row level security;
alter table annotations     disable row level security;
alter table case_meshes     disable row level security;
alter table workflow_events disable row level security;
alter table ui_preferences  disable row level security;
