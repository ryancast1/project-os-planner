-- Use a fresh test fixture. pg_net never dispatches rolled-back requests.
begin;
do $$
declare
 id uuid;
 instant bigint:=floor(extract(epoch from now())*1000);
 sample jsonb:=jsonb_build_object('rate',0,'time',instant,'last7',null,'last24',0);
 plan jsonb;
 owner uuid;
begin
  select owner_id into strict owner from tidbyt_private.devices where device='nyc-test';
  insert into tidbyt_private.devices(device,owner_id,placements)
    select 'rain-check',owner,jsonb_build_array(jsonb_set(placements->0,'{settings,sample}','"Live"'))
    from tidbyt_private.devices where device='nyc-test';
  insert into tidbyt_private.releases(device,app,version,definition,reviewed,published,active)
    select 'rain-check',app,version,definition,true,true,true from tidbyt_private.releases
    where device='nyc-test' and app='rain' and active;
  insert into tidbyt_private.rain_feed(device,endpoint) values ('rain-check','https://test.supabase.co/functions/v1/tidbyt-nyc-rain');
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.tidbyt_rain('rain-check');
    raise exception 'Wrong owner can refresh';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  assert public.tidbyt_rain('rain-check') is null;
  select request_id into strict id from tidbyt_private.rain_feed where device='rain-check';
  assert id is not null;
  assert public.tidbyt_rain('rain-check') is null;
  assert not public.tidbyt_rain_refresh(id,'finish',sample);
  assert public.tidbyt_rain_refresh(id,'claim',null);
  assert not public.tidbyt_rain_refresh(id,'claim',null);
  assert not public.tidbyt_rain_refresh(id,'finish',sample||'{"time":1}');
  assert public.tidbyt_rain_refresh(id,'finish',sample);
  assert not public.tidbyt_rain_refresh(id,'finish',sample);
  assert public.tidbyt_rain('rain-check')=sample;
  plan:=public.tidbyt_frame('rain-check');
  assert plan#>'{definition,reading}'=sample;
  update tidbyt_private.rain_feed set latest=sample||'{"time":1}' where device='rain-check';
  assert public.tidbyt_rain('rain-check') is null;
  assert public.tidbyt_frame('rain-check',null,(plan->>'ticket')::uuid,200)->>'accepted'='false';
  perform set_config('request.headers',jsonb_build_object('x-tidbyt-cached',plan->>'cacheKey')::text,true);
  plan:=public.tidbyt_frame('rain-check');
  assert plan#>'{definition,reading}'='null'::jsonb;
  assert not has_function_privilege('authenticated','public.tidbyt_rain_refresh(uuid,text,jsonb)','execute');
  assert not has_function_privilege('anon','public.tidbyt_rain(text)','execute');
end $$;
rollback;
