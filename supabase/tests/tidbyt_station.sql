-- Test on a transactional clone. No HTTP call is committed.
begin;
do $$
declare
  d tidbyt_private.devices;
  req uuid;
  item jsonb;
  t bigint:=floor(extract(epoch from now())*1000);
begin
  insert into tidbyt_private.devices(device,owner_id)
    select 'station-check',owner_id from tidbyt_private.devices where device='nyc-test' returning * into strict d;
  insert into tidbyt_private.feeds(device,source,endpoint)
    values(d.device,'station','https://test.supabase.co/functions/v1/tidbyt-nyc-station');
  assert tidbyt_private.station(d,'indoor',true) is null;
  select request_id into strict req from tidbyt_private.feeds where device=d.device;
  assert tidbyt_private.station(d,'barometer',true) is null;
  assert public.tidbyt_feed_refresh(req,'claim',null)->>'source'='station';
  assert public.tidbyt_feed_refresh(req,'finish',jsonb_build_object('now',t/1000,'time',t,
    'temperature',jsonb_build_array(jsonb_build_array(t/1000,20)),'celsius',20,'humidity',42,
    'co2',500,'outside',55,'pressure',jsonb_build_array(jsonb_build_array(t/1000,1015))))='true'::jsonb;
  item:=tidbyt_private.station(d,'dashboard',true);
  assert item->>'celsius'='20' and item->>'outside'='55' and not (item ?| array['temperature','humidity','pressure','co2']);
  assert tidbyt_private.station(d,'inout',true)=item;
  item:=tidbyt_private.station(d,'barometer',true);
  assert item ? 'pressure' and not item ? 'temperature';
  item:=tidbyt_private.station(d,'indoor',true);
  assert item ? 'temperature' and not item ? 'pressure';
  update tidbyt_private.feeds set latest=jsonb_set(latest,'{time}','1') where device=d.device;
  assert tidbyt_private.station(d,'indoor',false) is null;
end $$;
rollback;
