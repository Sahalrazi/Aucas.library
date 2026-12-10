create table if not exists public.library_state (
  id integer primary key check (id = 1),
  payload jsonb not null default '{"members":[],"records":[],"departments":["BCA","BBA","BCOM","BSC","BA English","Other"],"deleted":[]}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.library_state enable row level security;
revoke all on public.library_state from anon, authenticated;
grant select, insert, update on public.library_state to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'library-photos',
  'library-photos',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view library photos" on storage.objects;
create policy "Public can view library photos"
on storage.objects for select
using (bucket_id = 'library-photos');
