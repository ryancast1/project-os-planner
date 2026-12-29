begin;
do $$
declare
  target constant text:='radar-test';
  owner uuid;
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  plan jsonb; receipt jsonb;
begin
  insert into tidbyt_private.devices(device,owner_id,placements)
  select target,owner_id,jsonb_build_array(
    jsonb_build_object('app','radar','id',a,'enabled',true,'settings','{"zoom":"65","loop":"5","wetOnly":"true"}'::jsonb,'seconds',15),
    jsonb_build_object('app','radar','id',b,'enabled',true,'settings','{"zoom":"34","loop":"5"}'::jsonb,'seconds',10))
    from tidbyt_private.devices where device='nyc-test' returning owner_id into strict owner;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  insert into tidbyt_private.releases(device,app,version,definition,active,published,reviewed)
    values(target,'radar',1,'{"name":"Radar","renderer":"radar","privacy":"private","defaults":{"zoom":"34","loop":"5"}}',true,true,true);
  perform tidbyt_private.check_settings('radar','{"zoom":"65","loop":"5","wetOnly":"true"}');
  perform tidbyt_private.check_settings('radar','{"zoom":"34","loop":"5"}');
  plan:=public.tidbyt_frame(target);
  assert plan->>'id'=a::text;
  perform set_config('request.headers','{"x-tidbyt-idle":"true"}',true);
  receipt:=public.tidbyt_frame(target,null,(plan->>'ticket')::uuid,0);
  assert receipt->>'skipped'='true';
  plan:=public.tidbyt_frame(target);
  assert plan->>'id'=b::text;
  assert exists(select from tidbyt_private.playback where device=target and render_errors=0 and total_frames=0);
  assert (select tidbyt_private.effective_rotation(d,clock_timestamp()+interval '179 seconds','simulation')->'reasons'->>a::text
    from tidbyt_private.devices d where device=target)='No precipitation';
  assert (select tidbyt_private.effective_rotation(d,clock_timestamp()+interval '181 seconds','simulation')#>>'{eligible,0}'
    from tidbyt_private.devices d where device=target)=a::text;
  perform public.tidbyt_frame(target,null,(plan->>'ticket')::uuid,0);
  assert exists(select from tidbyt_private.playback where device=target and render_errors=1);
end $$;
rollback;
