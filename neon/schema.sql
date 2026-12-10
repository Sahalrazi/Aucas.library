create table if not exists public.library_state (
  id smallint primary key check (id = 1),
  payload jsonb not null default '{"members":[],"records":[],"departments":["BCA","BBA","BCOM","BSC","BA English","Other"],"deleted":[]}'::jsonb,
  updated_at timestamptz not null default now()
);
