-- The BUU-LSPINE dataset contains diagnosis codes outside 0-4 (e.g. 21).
-- Remove the hard check constraint and store raw codes as-is.
alter table annotations drop constraint annotations_diagnosis_code_check;
