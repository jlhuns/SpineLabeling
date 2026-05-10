-- SpineLabeling initial schema
-- Run this in Supabase SQL editor or via supabase db push

-- ─── CASES ────────────────────────────────────────────────────────────────────
create table cases (
  id          uuid primary key default gen_random_uuid(),
  patient_ref text not null,
  dataset     text not null default 'unknown',
  status      text not null default 'Labeling'
                check (status in (
                  'Labeling', 'Labeling Done',
                  'QASO', 'Needs Work',
                  'Fixing', 'Fixing Done',
                  'Approved'
                )),
  metadata    jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ─── CASE IMAGES ──────────────────────────────────────────────────────────────
create table case_images (
  id                      uuid primary key default gen_random_uuid(),
  case_id                 uuid not null references cases on delete cascade,
  storage_path            text not null,
  filename                text not null,
  projection_angle_deg    float not null default 0,
  tilt_angle_deg          float not null default 0,
  pixel_spacing_mm        float not null default 0.2,
  width_px                int,
  height_px               int,
  file_type               text not null default 'jpg'
                            check (file_type in ('jpg', 'png', 'dcm')),
  imported_annotations    jsonb,
  created_at              timestamptz not null default now()
);

create index on case_images (case_id);

-- ─── ANNOTATIONS ──────────────────────────────────────────────────────────────
create table annotations (
  id              uuid primary key default gen_random_uuid(),
  image_id        uuid not null references case_images on delete cascade,
  type            text not null
                    check (type in ('free_paint', 'edge_line', 'point', 'text')),
  data            jsonb not null,
  -- data shape by type:
  --   free_paint:  { path: [{x,y}...], color, strokeWidth, opacity }
  --   edge_line:   { x1, y1, x2, y2, color }
  --   point:       { x, y, color, radius }
  --   text:        { x, y, text, color, fontSize }
  vertebra_level  text check (vertebra_level in ('L1','L2','L3','L4','L5','S1')),
  depth_hint      text not null default 'through'
                    check (depth_hint in ('through', 'surface', 'posterior', 'internal')),
  source          text not null default 'user'
                    check (source in ('import', 'user')),
  diagnosis_code  int  check (diagnosis_code between 0 and 4),
  created_by      uuid,
  created_at      timestamptz not null default now()
);

create index on annotations (image_id);

-- ─── CASE MESHES ──────────────────────────────────────────────────────────────
create table case_meshes (
  id              uuid primary key default gen_random_uuid(),
  case_id         uuid not null references cases on delete cascade,
  storage_path    text not null,
  method          text not null
                    check (method in ('biplanar', 'sart', 'fbp')),
  image_count     int not null,
  generated_at    timestamptz not null default now()
);

create index on case_meshes (case_id);

-- ─── WORKFLOW EVENTS ──────────────────────────────────────────────────────────
create table workflow_events (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references cases on delete cascade,
  from_status text,
  to_status   text not null,
  actor_id    uuid,
  notes       text,
  created_at  timestamptz not null default now()
);

create index on workflow_events (case_id);

-- ─── UI PREFERENCES ───────────────────────────────────────────────────────────
create table ui_preferences (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null,
  preference_key  text not null,
  value           jsonb not null default '{}',
  updated_at      timestamptz not null default now(),
  unique (user_id, preference_key)
);

-- ─── UPDATED_AT TRIGGER ───────────────────────────────────────────────────────
create or replace function update_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger cases_updated_at
  before update on cases
  for each row execute function update_updated_at();

create trigger ui_preferences_updated_at
  before update on ui_preferences
  for each row execute function update_updated_at();

-- ─── REALTIME ─────────────────────────────────────────────────────────────────
-- Enable realtime on annotations so all viewers sync live
alter publication supabase_realtime add table annotations;
alter publication supabase_realtime add table cases;
