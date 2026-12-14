create table if not exists public.library_state (
  id smallint primary key check (id = 1),
  payload jsonb not null default '{"members":[],"records":[],"departments":["BCA","BBA","BCOM","BSC","BA English","Other"],"deleted":[]}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.library_admin (
  id smallint primary key check (id = 1),
  phone text not null unique,
  username text not null unique,
  password_salt text not null,
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.library_auth_otp_limits (
  phone text not null,
  purpose text not null,
  window_started_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now(),
  send_count smallint not null default 1,
  primary key (phone, purpose)
);
