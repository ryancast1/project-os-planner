-- Test the production scheduler with a synthetic gauge in a disposable database.
begin;
do $$
declare d tidbyt_private.devices; k text:=gen_random_uuid()::text;
begin
 select * into strict d from tidbyt_private.devices where device='nyc-test';
 d.display:=d.display||'{"night":"disabled"}'::jsonb;
 d.muted_categories:='{}';
 d.placements:=jsonb_build_array(jsonb_build_object('id',k,'app','rain','enabled',true,'settings',jsonb_build_object('sample','Live')));
 insert into tidbyt_private.rain_feed(device,endpoint,latest)
 values(d.device,'https://test.supabase.co/functions/v1/tidbyt-nyc-rain',jsonb_build_object('time',floor(extract(epoch from now())*1000),'last24',0))
 on conflict(device) do update set latest=excluded.latest;
 assert tidbyt_private.rotation(d,now())->'reasons'->>k='Waiting for measurable rain · Last 24h';
 update tidbyt_private.rain_feed set latest=latest||'{"last24":0.004}'::jsonb where device=d.device;
 assert not (tidbyt_private.rotation(d,now())->'eligible' ? k);
 update tidbyt_private.rain_feed set latest=latest||'{"last24":0.01,"rate":0}'::jsonb where device=d.device;
 assert tidbyt_private.rotation(d,now())->'eligible' ? k;
 update tidbyt_private.rain_feed set latest=latest||'{"last24":null}'::jsonb where device=d.device;
 assert not (tidbyt_private.rotation(d,now())->'eligible' ? k);
 update tidbyt_private.rain_feed set latest=latest||'{"last24":0.005}'::jsonb where device=d.device;
 assert tidbyt_private.rotation(d,now())->'eligible' ? k;
 assert not (tidbyt_private.rotation(d,now()+interval '16 minutes')->'eligible' ? k);
 delete from tidbyt_private.rain_feed where device=d.device;
 assert not (tidbyt_private.rotation(d,now())->'eligible' ? k);
end $$;
rollback;
