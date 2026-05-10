-- Add 'polygon' to the annotation type check constraint
alter table annotations drop constraint if exists annotations_type_check;
alter table annotations
  add constraint annotations_type_check
  check (type in ('free_paint', 'edge_line', 'point', 'text', 'polygon'));
