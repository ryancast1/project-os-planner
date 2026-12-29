-- Both full placement saves and quick timing edits accept whole seconds.
-- Keep all other command logic and privileges intact.
do $$
declare
  body text := pg_get_functiondef('tidbyt_private.command(text,bigint,jsonb)'::regprocedure);
  guide text := tidbyt_private.phone_guide();
begin
  if position('(rec->>''seconds'')::int % 5 = 0 and ' in body)=0
    or position(' or item.value::text::int%5<>0' in body)=0 then
    raise exception 'Unexpected duration validation';
  end if;
  -- The remaining text-to-integer casts reject fractional seconds.
  body:=replace(body,'(rec->>''seconds'')::int % 5 = 0 and ','');
  body:=replace(body,' or item.value::text::int%5<>0','');
  execute body;
  execute format('create or replace function tidbyt_private.phone_guide()
    returns text language sql immutable security invoker set search_path='''' as %L',
    format('select %L::text',replace(guide,'sets time in five-second increments.',
      'accepts whole seconds from 5 through 86400.')));
end $$;
