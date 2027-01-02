create table public.sex_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  type text not null check (type in ('solo', 'partnered')),
  partner_name text,
  rating integer check (rating between 1 and 5),
  notes text,
  created_at timestamptz not null default now(),
  check (type = 'partnered' or (partner_name is null and rating is null))
);

create index sex_log_history_idx on public.sex_log (user_id, occurred_at desc, id desc);

alter table public.sex_log enable row level security;
revoke all on public.sex_log from public, anon, authenticated, service_role;
grant select, delete,
  insert (user_id, occurred_at, type, partner_name, rating, notes),
  update (occurred_at, type, partner_name, rating, notes)
  on public.sex_log to authenticated;

create policy "Owners manage their own entries" on public.sex_log
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
