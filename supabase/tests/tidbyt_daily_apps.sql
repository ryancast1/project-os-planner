-- Isolated blank database ONLY, with synthetic fixtures from the test harness.
-- Never seed activity tables on the hosted project.
begin;
do $$
declare
  uid uuid; other_id uuid:=gen_random_uuid();
  pre timestamptz:='2026-03-08T03:59:59-04:00';
  post timestamptz:=pre+interval '1 second';
  s jsonb; d tidbyt_private.devices; k uuid; img jsonb;
begin
  select owner_id into strict uid from tidbyt_private.devices where device='nyc-test';
  assert tidbyt_private.tracking_day(pre)='2026-03-07';
  assert tidbyt_private.tracking_day(post)='2026-03-08';
  assert tidbyt_private.tracking_day('2026-11-01T01:30:00-04:00')='2026-10-31';
  assert tidbyt_private.tracking_day('2026-11-01T01:30:00-05:00')='2026-10-31';
  assert tidbyt_private.tracking_day('2026-11-01T03:59:59-05:00')='2026-10-31';
  assert tidbyt_private.tracking_day('2026-11-01T04:00:00-05:00')='2026-11-01';
  insert into public.trich_events(user_id,occurred_on,submitted_at,local_time,trich) values
    (uid,'2026-03-07',pre,'03:59',2),(uid,'2026-03-07',null,null,2),
    (uid,'2026-03-07',pre,'03:59',1),(uid,'2026-03-08',post,'04:00',2),
    (other_id,'2026-03-07',pre,'03:59',2);
  insert into public.weed_hits(user_id,occurred_on,occurred_at,time_zone) values
    (uid,'2026-03-08','03:59','America/New_York'),(other_id,'2026-03-08','03:59','America/New_York');
  insert into public.alcohol_entries(user_id,occurred_on,occurred_at,time_zone,standard_drinks) values
    (uid,'2026-03-08','03:59','America/New_York',1.5);
  s:=tidbyt_private.tracker(uid,'trich',pre);
  assert s->>'today'='2' and s#>>'{hours,23}'='1' and jsonb_array_length(s->'trend')=121;
  assert (s->>'nextBoundaryMs')::bigint=extract(epoch from post)*1000;
  s:=tidbyt_private.tracker(uid,'trich',post);
  assert s->>'today'='1' and s#>>'{hours,0}'='1';
  s:=tidbyt_private.tracker(uid,'elapsed',pre);
  assert s->>'today'='1' and s->>'drinks'='1.5';
  s:=tidbyt_private.tracker(uid,'elapsed',post);
  assert s->>'today'='0' and s->>'week'='1' and s->>'month'='1.5';
  s:=tidbyt_private.tracker(uid,'dashboard',pre);
  assert s->>'hits'='1' and s->>'pulls'='2' and s->>'weedNext'=s->>'trichNext';
  s:=tidbyt_private.tracker(uid,'dashboard',post);
  assert s->>'hits'='0' and s->>'pulls'='1';
  assert not has_function_privilege('anon','tidbyt_private.tracker(uuid,text,timestamptz)','execute');
  assert not has_function_privilege('authenticated','public.tidbyt_feed_refresh(uuid,text,jsonb)','execute');
  insert into tidbyt_private.devices(device,owner_id,placements)
    values('daily-check',uid,'[{"id":"10000000-0000-4000-8000-000000000001","app":"trich","name":"Trich","seconds":30,"enabled":true,"settings":{}}]')
    returning * into d;
  insert into tidbyt_private.releases(device,app,version,definition,reviewed,published,active)
    values(d.device,'trich',1,'{"name":"Trich","renderer":"trich","privacy":"private","defaults":{}}',true,true,true);
  perform set_config('request.jwt.claim.sub',other_id::text,true);
  begin
    perform public.tidbyt_definition(d.device,'trich');
    raise exception 'Wrong owner';
  exception when no_data_found or insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',uid::text,true);
  assert public.tidbyt_definition(d.device,'trich') ? 'stats';
  img:=public.tidbyt_frame(d.device);
  assert img#>'{definition,stats}' is not null and img->>'cacheKey' is null;
  assert img->>'dwell'='15' and img->>'remaining'='15';
  assert public.tidbyt_frame(d.device,null,(img->>'ticket')::uuid,600)->>'accepted'='true';
  assert not exists(select from tidbyt_private.playback where selection::text like '%lastMs%');
  insert into tidbyt_private.feeds(device,source,endpoint) values(d.device,'forecast','https://test.supabase.co/functions/v1/tidbyt-nyc-feeds');
  assert tidbyt_private.feed(d,'forecast',true) is null;
  select request_id into strict k from tidbyt_private.feeds where device=d.device;
  assert public.tidbyt_feed_refresh(k,'claim',null)->>'source'='forecast';
  assert public.tidbyt_feed_refresh(k,'claim',null) is null;
  assert public.tidbyt_feed_refresh(k,'finish',jsonb_build_object('time',floor(extract(epoch from now())*1000),'days','[1,2,3,4,5,6,7]'::jsonb))='true'::jsonb;
  assert tidbyt_private.feed(d,'forecast',false) is not null;
  insert into public.weather_trips(id,user_id,starts_at,ends_at,latitude,longitude)
    values(gen_random_uuid(),uid,now() at time zone 'America/New_York',(now() at time zone 'America/New_York')+interval '2 hours',12,34);
  assert tidbyt_private.feed(d,'forecast',false) is null;
end $$;
rollback;
