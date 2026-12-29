-- One station snapshot, projected to the fields required by the selected app.
alter table tidbyt_private.feeds drop constraint feeds_source_check,
  drop constraint feeds_endpoint_check,
  add constraint feeds_source_check check(source in ('treasury','weather','forecast','station')),
  add constraint feeds_endpoint_check check(endpoint ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/tidbyt-nyc-(feeds|station)$'
    and (source='station')=(right(endpoint,8)='-station'));

create function tidbyt_private.station(d tidbyt_private.devices,kind text,refresh boolean)
returns jsonb language plpgsql volatile set search_path='' as $$
declare data jsonb:=tidbyt_private.feed(d,'station',refresh);
begin
  if data is null or (data->>'time')::bigint<extract(epoch from clock_timestamp())*1000-2700000 then
    return null;
  end if;
  case kind
    when 'indoor' then return data-array['pressure','outside'];
    when 'barometer' then
      if jsonb_typeof(data->'pressure')='array' then
        return data-array['temperature','outside','celsius','humidity','co2'];
      end if;
    when 'inout','dashboard' then
      if jsonb_typeof(data->'outside')='number' then
        return data-array['pressure','temperature','humidity','co2'];
      end if;
    else raise exception 'Unknown station view';
  end case;
  return null;
end $$;
revoke execute on function tidbyt_private.station(tidbyt_private.devices,text,boolean) from public,anon,authenticated;

create or replace function tidbyt_private.feed_context(owner uuid, source text, instant timestamptz)
returns jsonb language sql stable set search_path='' as $$
  with bounds as (select (instant at time zone 'America/New_York')::date as d)
  select case when source in ('treasury','station') then '{}'::jsonb else jsonb_build_object('date',d,
    'hour',case when source='weather' then extract(hour from instant at time zone 'America/New_York') end,
    'trips',coalesce((select jsonb_agg(jsonb_build_object('starts_at',starts_at,'ends_at',ends_at,
      'latitude',round(latitude::numeric,2),'longitude',round(longitude::numeric,2)) order by starts_at,id)
      from public.weather_trips where user_id=owner and ends_at>starts_at and ends_at>d
        and starts_at<d+(case when source='forecast' then 7 else 1 end)),'[]'::jsonb)) end
  from bounds
$$;

create or replace function tidbyt_private.feed(d tidbyt_private.devices, kind text, refresh boolean)
returns jsonb language plpgsql volatile set search_path='' as $$
declare
  f tidbyt_private.feeds;
  ctx bytea:=sha256(convert_to(tidbyt_private.feed_context(d.owner_id,kind,now())::text,'UTF8'));
  period interval:=case when kind='forecast' then interval '15 minutes' else interval '5 minutes' end;
begin
  select * into f from tidbyt_private.feeds where device=d.device and source=kind;
  if not found then return null; end if;
  if refresh and (f.requested_at is null or f.requested_at<=now()-period
      or (f.pending_context is distinct from ctx and f.requested_at<now()-interval '30 seconds')) then
    begin
      update tidbyt_private.feeds set requested_at=now(),pending_context=ctx,request_id=gen_random_uuid(),claimed=false
        where device=d.device and source=kind and requested_at is not distinct from f.requested_at
        returning * into f;
      if found then
        perform net.http_post(url:=f.endpoint,body:='{}'::jsonb,
          headers:=jsonb_build_object('x-tidbyt-request',f.request_id),timeout_milliseconds:=25000);
      else
        select * into f from tidbyt_private.feeds where device=d.device and source=kind;
      end if;
    exception when others then
      update tidbyt_private.feeds set requested_at=now(),pending_context=ctx,failures=failures+1
        where device=d.device and source=kind returning * into f;
    end;
  end if;
  if f.saved_context=ctx and f.refreshed_at>now()-period*3 then
    return f.latest;
  end if;
  return null;
end $$;
revoke execute on function tidbyt_private.tracking_day(timestamptz),
  tidbyt_private.tracker(uuid,text,timestamptz),tidbyt_private.feed_context(uuid,text,timestamptz),
  tidbyt_private.feed(tidbyt_private.devices,text,boolean) from public,anon,authenticated;

create or replace function public.tidbyt_feed_refresh(request_id uuid, action text, reading jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f tidbyt_private.feeds; ctx jsonb;
begin
  select * into f from tidbyt_private.feeds x where x.request_id=$1 and x.requested_at>now()-interval '55 seconds' for update;
  if not found then return null; end if;
  if action='claim' and not f.claimed and f.requested_at>now()-interval '30 seconds' then
    select tidbyt_private.feed_context(owner_id,f.source,now()) into strict ctx from tidbyt_private.devices where device=f.device;
    if sha256(convert_to(ctx::text,'UTF8')) is distinct from f.pending_context then return null; end if;
    update tidbyt_private.feeds x set claimed=true where x.request_id=$1;
    return jsonb_build_object('source',f.source,'trips',ctx->'trips');
  end if;
  if action is distinct from 'finish' or not f.claimed then return null; end if;
  if reading is not null and not coalesce(
    jsonb_typeof(reading)='object' and octet_length(reading::text)<case when f.source='station' then 65536 else 32768 end
    and jsonb_typeof(reading->'time')='number'
    and (reading->>'time')::bigint between extract(epoch from now())*1000
      - case when f.source='treasury' then 345600000 else 3600000 end and extract(epoch from now())*1000+900000
    and case f.source when 'station' then
      reading-array['time','now','celsius','humidity','co2','temperature','pressure','outside']='{}'
      and jsonb_typeof(reading->'now')='number' and jsonb_typeof(reading->'celsius')='number'
      and (reading->>'time')::bigint between extract(epoch from now())*1000-2700000 and extract(epoch from now())*1000+60000
      and jsonb_typeof(reading->'pressure') in ('array','null') and jsonb_typeof(reading->'temperature') in ('array','null')
      when 'treasury' then reading-array['time','day','year','rate','prior']='{}'
      and jsonb_array_length(reading->'day') between 1 and 512 and jsonb_array_length(reading->'year') between 1 and 512
      when 'weather' then reading-array['time','chart']='{}' and jsonb_array_length(reading#>'{chart,values}')=24
      when 'forecast' then reading-array['time','days']='{}' and jsonb_array_length(reading->'days')=7 end,false)
    then return null; end if;
  update tidbyt_private.feeds x set request_id=null,claimed=false,failures=failures+(reading is null)::int,
    latest=coalesce(reading,latest),saved_context=case when reading is null then saved_context else pending_context end,
    refreshed_at=case when reading is null then refreshed_at else now() end where x.request_id=$1;
  return 'true'::jsonb;
end $$;
revoke execute on function public.tidbyt_feed_refresh(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.tidbyt_feed_refresh(uuid,text,jsonb) to service_role;

create or replace function tidbyt_private.check_settings(renderer text, s jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(jsonb_typeof(s)='object' and case renderer
    when 'rain' then s - array['sample','accent']='{}' and s->>'sample' in ('Wet','Dry','Live')
      and s->>'accent' ~ '^#[0-9a-fA-F]{6}$'
    when 'stocks' then s - array['market','symbol']='{}' and jsonb_typeof(s->'symbol')='string'
      and case when s->>'market'='symbol' then s->>'symbol' ~ '^[A-Z][A-Z0-9.-]{0,11}$'
        else s->>'market' in ('dow','sp500','nasdaq') and s->>'symbol'='' end
    when 'indoor' then s='{}'
    when 'inout' then s='{}'
    when 'barometer' then s='{}'
    when 'dashboard' then s='{}'
    when 'elapsed' then s='{}'
    when 'trich' then s='{}'
    when 'treasury' then s='{}'
    when 'weather' then s='{}'
    when 'forecast' then s='{}'
    when 'bitcoin' then s='{}'
    when 'pixels' then s='{}'
    else false end,false) then raise exception 'Invalid app settings'; end if;
end $$;


-- Keep preview input separate from release definitions, settings and change logs.
create or replace function tidbyt_private.definition_for_owner(target text, app_key text, release_version int)
returns jsonb language plpgsql security definer volatile set search_path='' as $$
declare spec jsonb; d tidbyt_private.devices; kind text;
begin
  select * into strict d from tidbyt_private.devices where owner_id=auth.uid() and device=target;
  select r.definition into strict spec from tidbyt_private.releases r
    where r.device=target and r.app=app_key and (case when release_version is null then r.active else r.version=release_version end);
  kind:=spec->>'renderer';
  if kind in ('elapsed','trich','dashboard') then
    spec:=spec||jsonb_build_object('stats',tidbyt_private.tracker(d.owner_id,kind,statement_timestamp()));
  end if;
  if kind in ('indoor','inout','barometer','dashboard') then
    spec:=spec||jsonb_build_object('data',tidbyt_private.station(d,kind,true));
  elsif kind in ('treasury','weather','forecast') then
    spec:=spec||jsonb_build_object('data',tidbyt_private.feed(d,kind,true));
  end if;
  return spec;
end $$;
alter function public.tidbyt_definition(text,text,int) volatile;
create or replace function tidbyt_private.frame(target text, proof text, ticket uuid, image_bytes int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d tidbyt_private.devices;
  p tidbyt_private.playback;
  stream text := case when proof is null then 'simulation' else 'screen' end;
  instant timestamptz := clock_timestamp();
  state jsonb; chosen jsonb; plan jsonb; spec jsonb;
  candidates uuid[]; previous uuid; selected uuid;
  cache_key text; known text; gauge jsonb; feed text; quote_data jsonb; kind text; payload jsonb;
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
  kind:=spec->>'renderer';
  if kind in ('elapsed','trich','dashboard') then
    -- Never replay the same 15-second clock during longer placements.
    dwell:=least(seconds_left,15);
    plan:=plan || jsonb_build_object('dwell',dwell,'remaining',seconds_left-dwell);
    if ticket is null then
      spec:=spec||jsonb_build_object('stats',tidbyt_private.tracker(d.owner_id,kind,instant));
    end if;
  end if;
  if kind in ('indoor','inout','barometer','dashboard','treasury','weather','forecast') then
    payload:=case when kind in ('indoor','inout','barometer','dashboard')
      then tidbyt_private.station(d,kind,ticket is null)
      else tidbyt_private.feed(d,kind,ticket is null) end;
    plan:=plan||jsonb_build_object('dataAt',payload->'time','source',kind,
      'version',encode(sha256(convert_to(coalesce(payload::text,''),'UTF8')),'hex'));
    spec:=spec||jsonb_build_object('data',payload);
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
  if spec->>'renderer' in ('rain','stocks','bitcoin','pixels','treasury','weather','forecast','indoor','inout','barometer') then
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
