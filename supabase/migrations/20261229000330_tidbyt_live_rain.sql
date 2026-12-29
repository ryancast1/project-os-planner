-- A single gauge for NYC. The endpoint is provisioned privately after deployment.
-- No scheduler, historical log, provider credential or image in Postgres.
create table tidbyt_private.rain_feed (
  device text primary key references tidbyt_private.devices on delete cascade,
  endpoint text not null check(endpoint ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/tidbyt-nyc-rain$'),
  requested_at timestamptz,
  request_id uuid,
  claimed boolean not null default false,
  latest jsonb,
  refreshed_at timestamptz,
  failures bigint not null default 0
);
alter table tidbyt_private.rain_feed enable row level security;
revoke all on tidbyt_private.rain_feed from public,anon,authenticated;

-- Queue after commit. Concurrent requests reuse the same last good reading.
create function tidbyt_private.rain(target text, refresh boolean)
returns jsonb language plpgsql volatile set search_path='' as $$
declare f tidbyt_private.rain_feed;
begin
  select * into f from tidbyt_private.rain_feed where device=target;
  if not found then return null; end if;
  if refresh and (f.requested_at is null or f.requested_at<=now()-interval '5 minutes') then
    begin
      update tidbyt_private.rain_feed set requested_at=now(),request_id=gen_random_uuid(),claimed=false
        where device=target and requested_at is not distinct from f.requested_at
        returning * into f;
      if found then
        perform net.http_post(url:=f.endpoint, body:='{}'::jsonb,
          headers:=jsonb_build_object('x-tidbyt-request',f.request_id),timeout_milliseconds:=25000);
      else
        select * into f from tidbyt_private.rain_feed where device=target;
      end if;
    exception when others then
      update tidbyt_private.rain_feed set requested_at=now(), failures=failures+1
        where device=target returning * into f;
    end;
  end if;
  if (f.latest->>'time')::bigint between extract(epoch from clock_timestamp())*1000-900000
    and extract(epoch from clock_timestamp())*1000+120000 then return f.latest; end if;
  return null;
end $$;
revoke execute on function tidbyt_private.rain(text,boolean) from public,anon,authenticated;

-- No gauge data in the HTTP response. A claim can be used only once.
create function public.tidbyt_rain_refresh(request_id uuid, action text, reading jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if action='claim' then
    update tidbyt_private.rain_feed f set claimed=true
      where f.request_id=$1 and not f.claimed and f.requested_at>now()-interval '30 seconds';
    return found;
  end if;
  if action is distinct from 'finish' then return false; end if;
  if reading is not null and not coalesce(
    jsonb_typeof(reading)='object' and reading-array['time','rate','last24','last7']='{}'
    and jsonb_typeof(reading->'time')='number'
    and (reading->>'time')::bigint between extract(epoch from now())*1000-900000 and extract(epoch from now())*1000+120000
    and jsonb_typeof(reading->'rate')='number' and (reading->>'rate')::numeric between 0 and 100
    and (reading->'last24'='null' or (jsonb_typeof(reading->'last24')='number' and (reading->>'last24')::numeric between 0 and 100))
    and (reading->'last7'='null' or (jsonb_typeof(reading->'last7')='number' and (reading->>'last7')::numeric between 0 and 100)),false)
    then return false; end if;
  update tidbyt_private.rain_feed f set request_id=null,claimed=false,
    failures=failures+(reading is null)::int, latest=coalesce(reading,latest),
    refreshed_at=case when reading is null then refreshed_at else now() end
    where f.request_id=$1 and f.claimed and f.requested_at>now()-interval '60 seconds'
    and (reading is null or f.latest is null or (reading->>'time')::bigint>=(f.latest->>'time')::bigint);
  return found;
end $$;
revoke execute on function public.tidbyt_rain_refresh(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.tidbyt_rain_refresh(uuid,text,jsonb) to service_role;

create function tidbyt_private.rain_for_owner(target text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from tidbyt_private.devices where device=target and owner_id=auth.uid()) then
    raise exception 'Device access denied' using errcode='42501';
  end if;
  return tidbyt_private.rain(target,true);
end $$;
create function public.tidbyt_rain(target text)
returns jsonb language sql security invoker set search_path='' as $$
  select tidbyt_private.rain_for_owner(target)
$$;
revoke execute on function tidbyt_private.rain_for_owner(text),public.tidbyt_rain(text) from public,anon,authenticated;
grant execute on function tidbyt_private.rain_for_owner(text),public.tidbyt_rain(text) to authenticated;

create or replace function tidbyt_private.check_settings(renderer text, s jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(jsonb_typeof(s)='object' and case renderer
    when 'rain' then s - array['sample','accent']='{}' and s->>'sample' in ('Wet','Dry','Live')
      and s->>'accent' ~ '^#[0-9a-fA-F]{6}$'
    when 'stocks' then s - array['market','symbol']='{}' and jsonb_typeof(s->'symbol')='string'
      and case when s->>'market'='symbol' then s->>'symbol' ~ '^[A-Z][A-Z0-9.-]{0,11}$'
        else s->>'market' in ('dow','sp500','nasdaq') and s->>'symbol'='' end
    when 'bitcoin' then s='{}'
    when 'pixels' then s='{}'
    else false end,false) then raise exception 'Invalid app settings'; end if;
end $$;

create or replace function tidbyt_private.preview(target text,app_key text,release_version int default null,settings jsonb default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare spec jsonb; pixels jsonb; v int;
begin
  select version,definition into strict v,spec from tidbyt_private.releases
    where device=target and app=app_key and (case when release_version is null then active else version=release_version end);
  settings:=coalesce(settings,spec->'defaults');
  perform tidbyt_private.check_settings(spec->>'renderer',settings);
  if spec->>'renderer'='rain' then
    if settings->>'sample'='Live' then raise exception 'Use the manager to preview Live or choose Wet or Dry for sample pixels'; end if;
    select jsonb_set(art,'{palette,a}',settings->'accent') into strict pixels
      from tidbyt_private.rain_samples where sample=settings->>'sample';
  elsif spec->>'renderer'='pixels' then
    pixels:=spec - array['name','privacy','renderer','defaults'];
  else
    raise exception 'Use the manager for this renderer preview';
  end if;
  return jsonb_build_object('app',app_key,'version',v,'width',64,'height',32,'center',true,'sample',true) || pixels;
end $$;

-- Kept outside the Data API. This is reference material for a fresh connector chat.
create or replace function tidbyt_private.phone_guide()
returns text language sql immutable security invoker set search_path='' as $$
select $guide$
Tidbyt NYC test device only. The physical display is still on stock software.
Read the current rows, settings, pins, mutes, catalog and revision using
select tidbyt_private.command('nyc-test');
To submit one approved edit, use select tidbyt_private.command('nyc-test', EXPECTED_REVISION, COMMAND_JSON::jsonb).
Pass the exact revision from the last read. A conflict requires a fresh read. Use the returned revision for each next command.
Identify placement IDs from rows. Use a specific placement UUID for pin, mute or remove. The same app may have multiple placements.
{"type":"pin","id":"UUID","until":null} sets a permanent pin. The same form with type mute mutes.
Use false instead of null to cancel one override, or an absolute Unix timestamp in milliseconds for timed expiry.
{"type":"normal"} clears all pins and mutes. {"type":"duration","seconds":{"UUID":15}} sets time in five-second increments.
{"type":"move","id":"UUID","pinned":false,"to":0} moves to the first position within that section.
{"type":"save","row":ROW} accepts a complete placement. Edit a copy of a listed row. For a new instance supply a fresh UUID, app key, name, enabled boolean, seconds and a copy of catalog defaults as settings. Optional window has start and end in HH:MM Eastern.
Versioned apps use immutable data. For example, create a new private pixel draft with
{"type":"draft","app":"my-art","definition":{"renderer":"pixels","name":"My art","privacy":"private","defaults":{},"palette":{"a":"#1eebb8"},"frames":[[".a.","aaa",".a."]],"delayMs":500}}
Each of 1 to 16 frames is an array of 1 to 32 equal-width rows, up to 64 characters wide. Palette keys are letters or digits. Dot means black. Frame delay is 100 to 5000 ms. JSON limit is 32 KB. Use the same app key and renderer for revisions.
Get an existing definition from select version,definition,active,published from tidbyt_private.releases where device='nyc-test' and app='APP_KEY' order by version desc;
Preview a pixel draft or WPB Rain using select tidbyt_private.preview('nyc-test','APP_KEY',VERSION); optional fourth parameter is the complete placement settings JSON.
The preview is a palette and frames of exact sample pixels. Center each on black at floor((64-width)/2), floor((32-height)/2). Show enlarged with nearest-neighbor scaling if the chat supports it. A Rain entry with sample set to Live uses the Ecowitt gauge. Use the manager for Live previews. Wet and Dry always use offline samples.
After checking a draft, {"type":"review","app":"APP_KEY","version":VERSION} marks it reviewed. Publishing is a separate command with type publish. Only published versions can be restored with type rollback. Check the result. Existing placement settings survive publication. New apps appear in Add app and require a separate save to enter rotation.
The manager supports stock and bitcoin fixture previews. New data sources or renderer code require engineering work. No executable code, network URLs, tokens, personal data or changes to stock jobs belong in this workflow.
$guide$::text
$$;
create or replace function tidbyt_private.snapshot(d tidbyt_private.devices)
returns jsonb language sql stable set search_path = '' as $$
 select tidbyt_private.effective_rotation(d,statement_timestamp(),'screen') || jsonb_build_object(
   'catalog',coalesce((select jsonb_agg((definition - array['frames','palette']) ||
     jsonb_build_object('id',app,'version',version) order by app)
     from tidbyt_private.releases where device=d.device and active),'[]'),
   'rainAt',(select (latest->>'time')::bigint from tidbyt_private.rain_feed where device=d.device
     and (latest->>'time')::bigint between extract(epoch from statement_timestamp())*1000-900000 and extract(epoch from statement_timestamp())*1000+120000),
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
  cache_key text; known text; gauge jsonb;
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
  if selected is not null then
    select definition into strict spec from tidbyt_private.releases where device=target and active and app=chosen->>'app';
  end if;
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
