-- Preserve confirmed closes independently of the live refresh interval.
create or replace function tidbyt_private.market_fresh(f tidbyt_private.market_feed, instant timestamptz)
returns boolean language sql immutable set search_path='' as $$
  with q as (select to_timestamp((f.latest->>'time')::double precision/1000) as traded)
  select f.latest is not null and traded <= instant + interval '1 minute' and (
    (f.refreshed_at > instant - interval '6 minutes'
      and traded >= coalesce(tidbyt_private.stock_open(f.source,instant),'-infinity'::timestamptz)
      and traded >= instant - case when f.source='bitcoin' then interval '5 minutes' else interval '96 hours' end)
    or coalesce(f.source='sp500' and f.latest->>'night'='false' and
      (f.latest#>>'{points,-1,0}'='960' or
       (f.latest#>>'{points,-1,0}'='780' and instant >= traded + interval '1 hour')),false)
    or (f.source='oil' and date_trunc('minute',traded at time zone 'America/New_York')::time
      in (time '16:59',time '17:00',time '13:29',time '13:30'))
  ) from q
$$;

create or replace function public.tidbyt_market_refresh(request_id uuid, action text, reading jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare feed text;
begin
  if action='claim' then
    update tidbyt_private.market_feed f set claimed=true
      where f.request_id=$1 and not f.claimed and f.requested_at>now()-interval '30 seconds'
      returning source into feed;
    return feed;
  end if;
  if action is distinct from 'finish' then return null; end if;
  select source into feed from tidbyt_private.market_feed f where f.request_id=$1
    and f.claimed and f.requested_at>now()-interval '55 seconds' for update;
  if not found then return null; end if;
  if reading is not null and not coalesce(
    jsonb_typeof(reading)='object' and octet_length(reading::text)<32768
    and jsonb_typeof(reading->'time')='number'
    and (reading->>'time')::bigint between extract(epoch from now())*1000
      - case when feed='bitcoin' then 300000 else 345600000 end and extract(epoch from now())*1000+60000
    and case when feed='bitcoin' then
      reading-array['time','price','prices','direction']='{}' and jsonb_array_length(reading->'prices')=64
      and jsonb_typeof(reading->'price')='number' and (reading->>'price')::numeric>0
      and reading->>'direction' in ('-1','0','1')
    when feed='oil' then
      reading-array['time','price','prior']='{}'
      and jsonb_typeof(reading->'price')='number' and (reading->>'price')::numeric>0
      and jsonb_typeof(reading->'prior')='number' and (reading->>'prior')::numeric>0
    else
      reading-array['time','label','night','change','points','split','start','end','price','pointChange']='{}'
      and jsonb_array_length(reading->'points') between 1 and 600
      and jsonb_typeof(reading->'change')='number' and jsonb_typeof(reading->'night')='boolean'
      and case when feed like 'symbol:%' then
        reading->>'label'=substr(feed,8) and reading->>'night'='false'
        and jsonb_typeof(reading->'pointChange')='number' and (reading->>'price')::numeric>0
      else reading->>'label'=(case feed when 'sp500' then 'S&P' when 'dow' then 'DOW' when 'nasdaq' then 'NASDAQ' end)
        || case when reading->>'night'='true' then ' FUTURES' else '' end
        or (feed='sp500' and reading->>'label' in ('FUT','S&P 500')) end end,false)
    then return null; end if;
  -- A delayed or fallback response must never replace a newer session.
  if feed in ('sp500','oil') and exists (
    select from tidbyt_private.market_feed f where f.request_id=$1
    and (f.latest->>'time')::bigint > (reading->>'time')::bigint
  ) then reading:=null; end if;
  update tidbyt_private.market_feed f set request_id=null, claimed=false,
    failures=failures+(reading is null)::int, latest=coalesce(reading,latest),
    refreshed_at=case when reading is null then refreshed_at else now() end
    where f.request_id=$1;
  return feed;
end $$;
