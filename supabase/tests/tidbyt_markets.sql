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
