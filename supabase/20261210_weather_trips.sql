begin;
create extension if not exists btree_gist;
create table public.weather_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  starts_at timestamp not null,
  ends_at timestamp not null,
  check (starts_at < ends_at and date_trunc('hour', starts_at) = starts_at
        and date_trunc('hour', ends_at) = ends_at),
  exclude using gist (user_id with =, tsrange(starts_at, ends_at, '[)') with &&)
);
alter table public.weather_trips enable row level security;
revoke all on public.weather_trips from anon, public;
grant select, insert, update, delete on public.weather_trips to authenticated;
create policy own_weather_trips on public.weather_trips for all to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
commit;
