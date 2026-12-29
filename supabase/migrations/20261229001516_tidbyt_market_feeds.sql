-- Each feed has one bounded snapshot. The two markets share a worker, but
-- requesting one never queues the other. No schedule or stock push endpoint.
create table tidbyt_private.market_feed (
  device text references tidbyt_private.devices on delete cascade,
  source text check (source in ('bitcoin','sp500')),
  endpoint text not null check(endpoint ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/tidbyt-nyc-markets$'),
  requested_at timestamptz,
  request_id uuid unique,
  claimed boolean not null default false,
  latest jsonb,
  refreshed_at timestamptz,
  failures bigint not null default 0,
  primary key (device,source)
);
alter table tidbyt_private.market_feed enable row level security;
revoke all on tidbyt_private.market_feed from public,anon,authenticated;

create function tidbyt_private.market_fresh(f tidbyt_private.market_feed, instant timestamptz)
returns boolean language sql immutable set search_path='' as $$
  select f.latest is not null and f.refreshed_at>instant-interval '6 minutes'
    and (f.latest->>'time')::bigint between extract(epoch from instant)*1000
      - case when f.source='bitcoin' then 300000 else 345600000 end
      and extract(epoch from instant)*1000+60000
$$;

create function tidbyt_private.market(target text, feed text, refresh boolean)
returns jsonb language plpgsql volatile set search_path='' as $$
declare f tidbyt_private.market_feed;
begin
  select * into f from tidbyt_private.market_feed where device=target and source=feed;
  if not found then return null; end if;
  if refresh and (f.requested_at is null or f.requested_at<=now()-
    case when feed='bitcoin' then interval '1 minute' else interval '2 minutes' end) then
    begin
      update tidbyt_private.market_feed set requested_at=now(),request_id=gen_random_uuid(),claimed=false
        where device=target and source=feed and requested_at is not distinct from f.requested_at
        returning * into f;
      if found then
        perform net.http_post(url:=f.endpoint,body:='{}'::jsonb,
          headers:=jsonb_build_object('x-tidbyt-request',f.request_id),timeout_milliseconds:=25000);
      else
        select * into f from tidbyt_private.market_feed where device=target and source=feed;
      end if;
    exception when others then
      update tidbyt_private.market_feed set requested_at=now(),failures=failures+1
        where device=target and source=feed returning * into f;
    end;
  end if;
  if tidbyt_private.market_fresh(f,clock_timestamp()) then return f.latest; end if;
  return null;
end $$;
revoke execute on function tidbyt_private.market(text,text,boolean),
  tidbyt_private.market_fresh(tidbyt_private.market_feed,timestamptz) from public,anon,authenticated;

-- Only the trusted reader can exchange a request ID for an allowed feed name.
create function public.tidbyt_market_refresh(request_id uuid, action text, reading jsonb)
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
    else
      reading-array['time','label','night','change','points','split']='{}'
      and jsonb_array_length(reading->'points') between 1 and 600
      and jsonb_typeof(reading->'change')='number' and jsonb_typeof(reading->'night')='boolean'
      and reading->>'label' in ('FUT','S&P 500') end,false)
    then return null; end if;
  update tidbyt_private.market_feed f set request_id=null, claimed=false,
    failures=failures+(reading is null)::int, latest=coalesce(reading,latest),
    refreshed_at=case when reading is null then refreshed_at else now() end
    where f.request_id=$1;
  return feed;
end $$;
revoke execute on function public.tidbyt_market_refresh(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.tidbyt_market_refresh(uuid,text,jsonb) to service_role;

create function tidbyt_private.market_for_owner(target text, feed text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from tidbyt_private.devices where device=target and owner_id=auth.uid()) then
    raise exception 'Device access denied' using errcode='42501';
  end if;
  return tidbyt_private.market(target,feed,true);
end $$;
create function public.tidbyt_market(target text,feed text)
returns jsonb language sql security invoker set search_path='' as $$
  select tidbyt_private.market_for_owner(target,feed)
$$;
revoke execute on function tidbyt_private.market_for_owner(text,text),public.tidbyt_market(text,text) from public,anon,authenticated;
grant execute on function tidbyt_private.market_for_owner(text,text),public.tidbyt_market(text,text) to authenticated;

create or replace function tidbyt_private.snapshot(d tidbyt_private.devices)
returns jsonb language sql stable set search_path = '' as $$
 select tidbyt_private.effective_rotation(d,statement_timestamp(),'screen') || jsonb_build_object(
   'catalog',coalesce((select jsonb_agg((definition - array['frames','palette']) ||
     jsonb_build_object('id',app,'version',version) order by app)
     from tidbyt_private.releases where device=d.device and active),'[]'),
   'rainAt',(select (latest->>'time')::bigint from tidbyt_private.rain_feed where device=d.device
     and (latest->>'time')::bigint between extract(epoch from statement_timestamp())*1000-900000 and extract(epoch from statement_timestamp())*1000+120000),
   'marketAt',(select jsonb_object_agg(source,latest->'time') from tidbyt_private.market_feed f
     where device=d.device and tidbyt_private.market_fresh(f,statement_timestamp())),
   'playback',coalesce((select jsonb_object_agg(channel,jsonb_build_object('at',floor(extract(epoch from served_at)*1000),
    'id',served_id,'errors',render_errors,'lastError',floor(extract(epoch from last_error_at)*1000),
    'revision',served_revision,'frames',total_frames,'bytes',total_bytes))
    from tidbyt_private.playback where device=d.device and (served_at is not null or last_error_at is not null)),'{}'))
$$;

create or replace function tidbyt_private.frame(target text, proof text, ticket uuid, image_bytes int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d tidbyt_private.devices;
  p tidbyt_private.playback;
  stream text := case when proof is null then 'simulation' else 'screen' end;
  instant timestamptz := clock_timestamp();
  state jsonb; chosen jsonb; plan jsonb; spec jsonb;
  candidates uuid[]; previous uuid; selected uuid;
  cache_key text; known text; gauge jsonb; feed text; quote_data jsonb;
  pinned boolean; seconds_left int; dwell int;
begin
  select * into d from tidbyt_private.devices where device=target and
    ((proof is null and auth.uid()=owner_id) or
    (length(proof)=64 and token_expires>instant and token_digest=sha256(convert_to(proof,'UTF8'))))
    for share;
  if not found then raise exception 'Device access denied' using errcode='42501'; end if;
  insert into tidbyt_private.playback(device,channel) values(target,stream) on conflict do nothing;
  select * into strict p from tidbyt_private.playback where device=target and channel=stream for update;
  instant:=clock_timestamp();
  state:=tidbyt_private.effective_rotation(d,instant,stream);
  pinned:=(state->>'pinMode')::boolean;
  previous:=case when pinned then p.pin_id else p.normal_id end;
  candidates:=array(select value::uuid from jsonb_array_elements_text(state->'eligible'));
  selected:=coalesce(candidates[array_position(candidates,previous)+1],candidates[1]);
  if (p.selection->>'remaining')::int>0 and p.served_revision=d.revision and p.served_id=any(candidates)
    and (p.selection->>'pinned')::boolean=pinned then
    selected:=p.served_id;
    seconds_left:=(p.selection->>'remaining')::int;
  end if;
  select value into chosen from jsonb_array_elements(d.placements) where value->>'id'=selected::text;
  seconds_left:=coalesce(seconds_left,(chosen->>'seconds')::int,15);
  dwell:=least(seconds_left,295);
  plan:=jsonb_build_object('revision',d.revision,'id',selected,'pinned',pinned,'dwell',dwell,
    'remaining',seconds_left-dwell,'brightness',case when (state->>'dark')::boolean then 0 else (d.display->>'brightness')::int end);
  if chosen#>>'{settings,sample}'='Live' then
    gauge:=tidbyt_private.rain(target,ticket is null);
    -- Recheck freshness at confirmation, even if the bytes came from memory.
    plan:=plan || jsonb_build_object('rainAt',gauge->'time');
  end if;
  if selected is not null then
    select definition into strict spec from tidbyt_private.releases where device=target and active and app=chosen->>'app';
  end if;
  feed:=case when spec->>'renderer'='bitcoin' then 'bitcoin'
    when spec->>'renderer'='stocks' and chosen#>>'{settings,market}'='sp500' then 'sp500' end;
  if feed is not null then
    quote_data:=tidbyt_private.market(target,feed,ticket is null);
    plan:=plan || jsonb_build_object('marketAt',quote_data->'time','feed',feed);
    spec:=spec || jsonb_build_object('quote',quote_data);
  end if;
  if ticket is not null then
    if p.lease is distinct from ticket or p.lease_until<=instant or p.selection->'reserved' is distinct from plan
      then return '{"accepted":false}'; end if;
    -- Zero is a failed render, never a delivered image. Do not advance either cursor.
    if image_bytes=0 and selected is not null then
      update tidbyt_private.playback set
        lease=null,lease_until=null,selection=p.selection-'reserved',
        retry_revision=d.revision,render_errors=render_errors+1,last_error_at=instant,
        retry_at=(case when retry_revision=d.revision then retry_at else '{}'::jsonb end) ||
          jsonb_build_object(selected::text,floor(extract(epoch from instant)*1000)+60000)
        where device=target and channel=stream;
      return '{"accepted":false,"skipped":true}';
    end if;
    if image_bytes is null or image_bytes not between 1 and 450000 then raise exception 'Invalid frame size'; end if;
    update tidbyt_private.playback set
      lease=null,lease_until=null,selection=plan,served_at=instant,served_id=selected,served_revision=d.revision,
      normal_id=case when not pinned and selected is not null then selected else normal_id end,
      pin_id=case when pinned then selected else pin_id end,
      total_frames=total_frames+1,total_bytes=total_bytes+image_bytes
      where device=target and channel=stream;
    return '{"accepted":true}';
  end if;
  if p.lease is not null and p.lease_until>instant and p.selection->'reserved'=plan
    then return '{"busy":true}'; end if;
  if spec->>'renderer'='rain' and chosen#>>'{settings,sample}'='Live' then
    spec:=spec || jsonb_build_object('reading',gauge);
  end if;
  -- The exact live reading (or its absence) is included in the key. Future live
  -- renderers must include their data version and privacy context or bypass reuse.
  if spec->>'renderer' in ('rain','stocks','bitcoin','pixels') then
    cache_key:=encode(sha256(convert_to(jsonb_build_array(d.owner_id,target,stream,d.revision,chosen,spec)::text,'UTF8')),'hex');
    known:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-tidbyt-cached';
  end if;
  ticket:=gen_random_uuid();
  update tidbyt_private.playback set lease=ticket,lease_until=instant+interval '8 seconds',
    selection=coalesce(p.selection,'{}') || jsonb_build_object('reserved',plan)
    where device=target and channel=stream;
  if cache_key=any(string_to_array(known,',')) then
    return plan || jsonb_build_object('ticket',ticket,'cacheKey',cache_key,'cached',true);
  end if;
  return plan || jsonb_build_object('ticket',ticket,'cacheKey',cache_key,'row',chosen,'definition',spec);
end $$;
