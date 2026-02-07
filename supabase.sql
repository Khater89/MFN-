-- MFN Schedule Portal v5 schema
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  full_name text,
  phone text,
  city text,
  service_type text,
  urgent boolean default false,
  notes text,
  start_at timestamptz,
  end_at timestamptz,
  status text default 'new',      -- new / confirmed / done / canceled
  source text default 'portal'
);

-- Enable RLS
alter table public.bookings enable row level security;

-- Authenticated users can read/write (tighten later)
create policy "bookings_read_auth"
on public.bookings for select
to authenticated
using (true);

create policy "bookings_insert_auth"
on public.bookings for insert
to authenticated
with check (true);

create policy "bookings_update_auth"
on public.bookings for update
to authenticated
using (true)
with check (true);

create policy "bookings_delete_auth"
on public.bookings for delete
to authenticated
using (true);
