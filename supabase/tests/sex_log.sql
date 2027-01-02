-- Run in an isolated test database after the migration. All changes roll back.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');

set local role authenticated;
do $$
declare
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  entry public.sex_log;
  invalid integer;
begin
  perform set_config('request.jwt.claim.sub', a::text, true);
  insert into public.sex_log (type) values ('solo') returning * into strict entry;
  assert entry.id is not null and entry.user_id = a;
  assert entry.occurred_at = now() and entry.created_at = now();
  insert into public.sex_log (type, user_id, occurred_at) values ('solo', a, entry.occurred_at);
  assert (select count(*) from public.sex_log) = 2;
  update public.sex_log set notes = 'test', occurred_at = '2026-12-31 02:00:00-05'
    where id = entry.id returning * into strict entry;
  assert entry.occurred_at = '2026-12-31 07:00Z' and entry.notes = 'test';

  begin
    insert into public.sex_log (type) values ('other');
    raise exception 'Invalid type accepted';
  exception when check_violation then null; end;
  foreach invalid in array array[0, 6] loop
    begin
      insert into public.sex_log (type, rating) values ('partnered', invalid);
      raise exception 'Invalid rating accepted';
    exception when check_violation then null; end;
  end loop;
  begin
    update public.sex_log set user_id = b where id = entry.id;
    raise exception 'Owner reassignment accepted';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub', b::text, true);
  assert not exists (select from public.sex_log);
  update public.sex_log set notes = null where id = entry.id;
  assert not found;
  delete from public.sex_log where id = entry.id;
  assert not found;
  begin
    insert into public.sex_log (user_id, type) values (a, 'solo');
    raise exception 'Forged owner accepted';
  exception when insufficient_privilege then null; end;
  insert into public.sex_log (type, partner_name, rating) values ('partnered', 'Test', 5);
  assert (select count(*) from public.sex_log) = 1;
  delete from public.sex_log;
  assert found;
  perform set_config('request.jwt.claim.sub', a::text, true);
  assert (select count(*) from public.sex_log) = 2;
end $$;

set local role anon;
do $$
begin
  begin
    perform 1 from public.sex_log;
    raise exception 'Anonymous read allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.sex_log (type) values ('solo');
    raise exception 'Anonymous insert allowed';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
