-- Isolated copy, no outbound request survives rollback.
begin;
do $$
declare
  owner uuid;
  source_id uuid;
  plan jsonb;
  sample jsonb:=jsonb_build_object('time',floor(extract(epoch from now())*1000),'prices',
    to_jsonb(array_fill(1,array[64])),'price',1,'direction',0);
begin
  insert into tidbyt_private.devices(device,owner_id,placements)
    select 'market-check',owner_id,jsonb_build_array(placements->2) from tidbyt_private.devices where device='nyc-test'
    returning owner_id into strict owner;
  insert into tidbyt_private.releases(device,app,version,definition,reviewed,published,active)
    select 'market-check',app,version,definition,true,true,true from tidbyt_private.releases
    where device='nyc-test' and app='bitcoin' and active;
  insert into tidbyt_private.market_feed(device,source,endpoint)
    select 'market-check',s,'https://test.supabase.co/functions/v1/tidbyt-nyc-markets'
    from unnest(array['bitcoin','sp500']) s;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.tidbyt_market('market-check','bitcoin');
    raise exception 'Wrong owner';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  assert tidbyt_private.stock_open('dow','2026-03-08 17:59-04') is null;
  assert tidbyt_private.stock_open('symbol:ABC','2026-03-08 18:00-04') is null;
  assert tidbyt_private.stock_open('dow','2026-03-08 18:00-04')='2026-03-08 18:00-04';
  assert tidbyt_private.stock_open('nasdaq','2026-03-09 09:29-04')='2026-03-08 18:00-04';
  assert tidbyt_private.stock_open('sp500','2026-03-09 09:30-04')='2026-03-09 09:30-04';
  perform public.tidbyt_market('market-check','symbol:MSFT');
  perform public.tidbyt_market('market-check','symbol:../');
  assert (select count(*) from tidbyt_private.market_feed where device='market-check')=3;
  select request_id into strict source_id from tidbyt_private.market_feed where device='market-check' and source='symbol:MSFT';
  assert public.tidbyt_market_refresh(source_id,'claim',null)='symbol:MSFT';
  assert public.tidbyt_market_refresh(source_id,'finish',jsonb_build_object('time',sample->'time',
    'label','MSFT','night',false,'points','[[570,1]]'::jsonb,'price',101,'pointChange',1,'change',1))='symbol:MSFT';
  plan:=public.tidbyt_frame('market-check');
  assert plan->>'feed'='bitcoin' and plan#>'{definition,quote}'='null'::jsonb;
  select request_id into strict source_id from tidbyt_private.market_feed where device='market-check' and source='bitcoin';
  assert source_id is not null;
  assert not exists(select from tidbyt_private.market_feed where device='market-check' and source='sp500' and request_id is not null);
  assert public.tidbyt_market('market-check','bitcoin') is null;
  assert public.tidbyt_market_refresh(source_id,'finish',sample) is null;
  assert public.tidbyt_market_refresh(source_id,'claim',null)='bitcoin';
  assert public.tidbyt_market_refresh(source_id,'claim',null) is null;
  assert public.tidbyt_market_refresh(source_id,'finish',sample||'{"time":1}') is null;
  assert public.tidbyt_market_refresh(source_id,'finish',sample)='bitcoin';
  assert public.tidbyt_market_refresh(source_id,'finish',sample) is null;
  assert public.tidbyt_frame('market-check',null,(plan->>'ticket')::uuid,100)->>'accepted'='false';
  perform set_config('request.headers',jsonb_build_object('x-tidbyt-cached',plan->>'cacheKey')::text,true);
  plan:=public.tidbyt_frame('market-check');
  assert plan#>'{definition,quote}'=sample;
  assert public.tidbyt_manage('market-check')#>'{marketAt,bitcoin}'=sample->'time';
  update tidbyt_private.market_feed set refreshed_at=now()-interval '7 minutes' where device='market-check';
  assert public.tidbyt_market('market-check','bitcoin') is null;
  assert public.tidbyt_frame('market-check',null,(plan->>'ticket')::uuid,100)->>'accepted'='false';
  assert not has_function_privilege('authenticated','public.tidbyt_market_refresh(uuid,text,jsonb)','execute');
  assert not has_function_privilege('anon','public.tidbyt_market(text,text)','execute');
end $$;
rollback;

begin;
do $$
declare
 d tidbyt_private.devices;
 placement uuid:=gen_random_uuid();
 quote jsonb; token uuid;
begin
 insert into tidbyt_private.devices(device,owner_id,placements)
 select 'markets-board',owner_id,jsonb_build_array(jsonb_build_object(
   'app','markets','id',placement,'seconds',10,'enabled',true,'settings','{}'::jsonb))
 from tidbyt_private.devices where device='nyc-test' returning * into strict d;
 perform tidbyt_private.check_settings('markets','{}');
 assert tidbyt_private.default_category('markets')='Markets';
 assert tidbyt_private.rotation(d,'2026-12-26 04:59Z')#>>'{eligible,0}'=placement::text;
 assert tidbyt_private.rotation(d,'2026-12-26 05:00Z')->'eligible'='[]';
 assert tidbyt_private.rotation(d,'2026-12-28 04:59Z')->'eligible'='[]';
 assert tidbyt_private.rotation(d,'2026-12-28 05:00Z')#>>'{eligible,0}'=placement::text;
 insert into tidbyt_private.market_feed(device,source,endpoint,latest,refreshed_at,requested_at)
 select d.device,s,'https://test.supabase.co/functions/v1/tidbyt-nyc-markets',
   jsonb_build_object('time',floor(extract(epoch from now())*1000),'price',110,'prices','[100,110]'::jsonb),now(),now()
 from unnest(array['bitcoin','sp500']) s;
 quote:=tidbyt_private.market(d.device,'markets',true);
 assert quote#>>'{bitcoin,prior}'='100' and quote->>'time' is null;
 select request_id into strict token from tidbyt_private.market_feed where device=d.device and source='oil';
 assert public.tidbyt_market_refresh(token,'claim',null)='oil';
 assert public.tidbyt_market_refresh(token,'finish',jsonb_build_object('time',floor(extract(epoch from now())*1000),'price',81,'prior',80))='oil';
 quote:=tidbyt_private.market(d.device,'markets',false);
 assert quote#>>'{oil,price}'='81' and quote#>>'{oil,prior}'='80';
end $$;
rollback;
