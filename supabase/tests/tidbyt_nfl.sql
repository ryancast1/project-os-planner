begin;
do $$
declare
  target constant text := 'nfl-test';
  owner uuid;
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  plan jsonb; receipt jsonb;
begin
  insert into tidbyt_private.devices(device,owner_id,placements)
  select target,owner_id,jsonb_build_array(
    jsonb_build_object('app','nfl-probability','id',a,'enabled',true,'settings','{}'::jsonb,'seconds',10),
    jsonb_build_object('app','nfl','id',b,'enabled',true,'settings','{"game":"123"}'::jsonb,'seconds',10))
    from tidbyt_private.devices where device='nyc-test' returning owner_id into strict owner;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  insert into tidbyt_private.releases(device,app,version,definition,active,published,reviewed)
    select target,app,1,jsonb_build_object('name','NFL','privacy','private','renderer',app,'defaults','{}'::jsonb),true,true,true
      from unnest(array['nfl','nfl-probability']) app;
  perform tidbyt_private.check_settings('nfl','{"game":"123"}');
  perform tidbyt_private.check_settings('nfl-probability','{}');
  begin
    perform tidbyt_private.check_settings('nfl','{"game":"123&extra"}');
    raise exception 'bad pick accepted';
  exception when others then
    if sqlerrm<>'Invalid app settings' then raise; end if;
  end;
  plan:=public.tidbyt_frame(target);
  assert plan->>'id'=a::text;
  perform set_config('request.headers','{"x-tidbyt-nfl-seconds":"0"}',true);
  receipt:=public.tidbyt_frame(target,null,(plan->>'ticket')::uuid,0);
  assert receipt->>'skipped'='true';
  plan:=public.tidbyt_frame(target);
  assert plan->>'id'=b::text;
  perform set_config('request.headers','{"x-tidbyt-nfl-seconds":"80"}',true);
  receipt:=public.tidbyt_frame(target,null,(plan->>'ticket')::uuid,3500);
  assert receipt->>'accepted'='true';
  assert exists(select from tidbyt_private.playback where device=target and render_errors=0
    and total_frames=1 and selection->>'dwell'='80' and selection->>'remaining'='0');
end $$;
rollback;
