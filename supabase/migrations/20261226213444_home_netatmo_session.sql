-- Netatmo OAuth tokens are encrypted by the Home API before storage.
create table if not exists public.home_netatmo_session (
  user_id uuid primary key references auth.users(id) on delete cascade,
  sealed_session text not null
);

alter table public.home_netatmo_session enable row level security;
revoke all on public.home_netatmo_session from public, anon, authenticated;
grant select, insert, update on public.home_netatmo_session to authenticated;

drop policy if exists "Manage own Netatmo session" on public.home_netatmo_session;
create policy "Manage own Netatmo session" on public.home_netatmo_session
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
