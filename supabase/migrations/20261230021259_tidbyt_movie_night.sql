-- Match Planner's Today column (03:00 local in NYC). Status does not affect the title.
create function tidbyt_private.movie_today(owner_key uuid, instant timestamptz)
returns text language sql stable set search_path='' as $$
  select btrim(m.title)
  from public.content_sessions s
  join public.movie_tracker m on m.id=s.movie_tracker_id and m.user_id=s.user_id
  where s.user_id=owner_key
    and s.scheduled_for=((instant at time zone 'America/New_York')-interval '3 hours')::date
    and nullif(btrim(m.title),'') is not null
  order by coalesce(s.day_sort_order,0),s.day_sort_order nulls last,s.created_at,s.id
  limit 1
$$;
revoke execute on function tidbyt_private.movie_today(uuid,timestamptz) from public,anon,authenticated;

create or replace function tidbyt_private.check_settings(renderer text, s jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(jsonb_typeof(s)='object' and case renderer
    when 'rain' then s - array['sample','accent']='{}' and s->>'sample' in ('Wet','Dry','Live')
      and s->>'accent' ~ '^#[0-9a-fA-F]{6}$'
    when 'stocks' then s - array['market','symbol']='{}' and jsonb_typeof(s->'symbol')='string'
      and case when s->>'market'='symbol' then s->>'symbol' ~ '^[A-Z][A-Z0-9.-]{0,11}$'
        else s->>'market' in ('dow','sp500','nasdaq') and s->>'symbol'='' end
    when 'movie-night' then s='{}'
    when 'subway' then s='{}'
    when 'radar' then s - 'wetOnly' = jsonb_build_object('zoom',s->>'zoom','loop',s->>'loop')
      and (not (s ? 'wetOnly') or s->'wetOnly'='"true"'::jsonb)
      and s->>'zoom' in ('24','34','65') and s->>'loop' in ('5','10')
    when 'nfl' then s='{}' or (s=jsonb_build_object('game',s->>'game') and s->>'game' ~ '^[0-9]{1,12}$')
    when 'nfl-probability' then s='{}' or (s=jsonb_build_object('game',s->>'game') and s->>'game' ~ '^[0-9]{1,12}$')
    when 'indoor' then s='{}'
    when 'inout' then s='{}'
    when 'barometer' then s='{}'
    when 'dashboard' then s='{}'
    when 'elapsed' then s='{}'
    when 'trich' then s='{}'
    when 'treasury' then s='{}'
    when 'weather' then s='{}'
    when 'forecast' then s='{}'
    when 'markets' then s='{}'
    when 'bitcoin' then s='{}'
    when 'pixels' then s='{}'
    else false end,false) then raise exception 'Invalid app settings'; end if;
end $$;

create or replace function tidbyt_private.rotation(d tidbyt_private.devices, instant timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with times as (select to_char(instant at time zone 'America/New_York','HH24:MI') as et),
  screen as (select et, (d.display->>'night') in ('blank','clock') and tidbyt_private.in_hours(d.display,et) as dark from times),
  overrides as (
    select *, jsonb_build_object('id',id,'until',floor(extract(epoch from expires_at)*1000)) as item
    from tidbyt_private.overrides where device=d.device and started_at<=instant and (expires_at is null or expires_at>instant)
  ), candidates as (
    select r->>'id' as id, idx, p.position as pin,
      array_position(d.category_layout,case when r->>'category'='None' then r->>'id'
        else coalesce(r->>'category',tidbyt_private.default_category(r->>'app')) end) as section_index,
      case when dark then 'Night mode' when not (r->>'enabled')::boolean then 'Disabled'
        when m.id is not null then 'Muted'
        when r->>'app'='markets' and extract(isodow from instant at time zone 'America/New_York')>5
          then 'Weekend'
        when r->>'app'='stocks' and extract(dow from instant at time zone 'America/New_York') in (0,6)
          and tidbyt_private.stock_open(r#>>'{settings,market}',instant) is null then 'Weekend'
        when coalesce(r->>'category',tidbyt_private.default_category(r->>'app')) = any(d.muted_categories)
          then 'Category muted'
        when p.id is null and r ? 'window' and not tidbyt_private.in_hours(r->'window',et) then 'Outside schedule'
        when r->>'app'='movie-night' and tidbyt_private.movie_today(d.owner_id,instant) is null
          then 'No movie scheduled today'
      end as reason
    from jsonb_array_elements(d.placements) with ordinality rows_(r,idx) cross join screen
    left join overrides p on p.kind='pin' and p.id::text=r->>'id'
    left join overrides m on m.kind='mute' and m.id::text=r->>'id'
  ), mode as (select exists(select from candidates where pin is not null and reason is null) as pinned),
  final as (select *,coalesce(reason,case when pinned and pin is null then 'Paused by pin' end) as excluded from candidates cross join mode)
  select jsonb_build_object('revision',d.revision,'display',d.display,'rows',d.placements,
    'pins',coalesce((select jsonb_agg(item order by position) from overrides where kind='pin'),'[]'),
    'mutes',coalesce((select jsonb_agg(item order by position) from overrides where kind='mute'),'[]'),
    'expiry',(select min((item->>'until')::bigint) from overrides),
    'pinMode',(select pinned from mode),'dark',(select dark from screen),
    'eligible',coalesce((select jsonb_agg(id order by section_index,idx) from final where excluded is null),'[]'),
    'reasons',coalesce((select jsonb_object_agg(id,excluded) from final where excluded is not null),'{}'))
$$;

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
  if kind='movie-night' then
    spec:=spec||jsonb_build_object('movieTitle',tidbyt_private.movie_today(d.owner_id,statement_timestamp()));
  end if;
  return spec;
end $$;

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
  play_at timestamptz; nfl_seconds text;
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
  if (state->>'dark')::boolean then
    -- Reuse the reserved timing on confirmation, but recheck the schedule,
    -- mode, brightness and revision. A settings change invalidates the lease.
    if p.lease_until > instant and p.selection#>>'{reserved,nightAt}' is not null
      and (p.selection#>>'{reserved,revision}')::bigint = d.revision then
      play_at:=to_timestamp((p.selection#>>'{reserved,nightAt}')::bigint/1000.0);
    else
      play_at:=instant;
      if stream='screen' and p.served_at > instant - make_interval(secs =>
          greatest(30,coalesce((p.selection->>'previousDwell')::int,0)+15)) then
        play_at:=instant+make_interval(secs=>coalesce((p.selection->>'dwell')::int,0));
      end if;
    end if;
    plan:=plan || tidbyt_private.night_frame(d.display,date_trunc('milliseconds',play_at));
  end if;
  if chosen#>>'{settings,sample}'='Live' then
    gauge:=tidbyt_private.rain(target,ticket is null);
    -- Recheck freshness at confirmation, even if the bytes came from memory.
    plan:=plan || jsonb_build_object('rainAt',gauge->'time');
  end if;
  if selected is not null then
    select definition into strict spec from tidbyt_private.releases where device=target and active and app=chosen->>'app';
  end if;
  kind:=spec->>'renderer';
  if kind='movie-night' then
    -- Recheck at confirmation so a reschedule invalidates a frame in flight.
    spec:=spec||jsonb_build_object('movieTitle',tidbyt_private.movie_today(d.owner_id,instant));
    plan:=plan||jsonb_build_object('version',encode(sha256(convert_to(
      jsonb_build_array(d.owner_id,spec->'movieTitle')::text,'UTF8')),'hex'));
  end if;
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
  feed:=case when kind in ('markets','bitcoin') then kind
    when spec->>'renderer'='stocks' then
      case when chosen#>>'{settings,market}'='symbol' then 'symbol:' || (chosen#>>'{settings,symbol}')
        else chosen#>>'{settings,market}' end end;
  if feed is not null then
    quote_data:=tidbyt_private.market(target,feed,ticket is null);
    plan:=plan || jsonb_build_object('marketAt',quote_data->'time','feed',feed);
    if kind='markets' then
      plan:=plan || jsonb_build_object('version',encode(sha256(convert_to(quote_data::text,'UTF8')),'hex'));
    end if;
    spec:=spec || jsonb_build_object('quote',quote_data);
  end if;
  if ticket is not null then
    if p.lease is distinct from ticket or p.lease_until<=instant or p.selection->'reserved' is distinct from plan
      then return '{"accepted":false}'; end if;
    -- A dry loop or idle probability chart skips a turn without changing pins,
    -- advancing the playback cursor or recording a failed image.
    if kind in ('nfl','nfl-probability','radar') then
      nfl_seconds:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-tidbyt-nfl-seconds';
      if image_bytes=0 and (
        (kind='nfl-probability' and nfl_seconds='0') or
        (nullif(current_setting('request.headers',true),'')::jsonb->>'x-tidbyt-idle'='true'
          and (kind='nfl-probability' or (kind='radar' and chosen#>>'{settings,wetOnly}'='true')))
      ) then
        update tidbyt_private.playback set lease=null,lease_until=null,selection=p.selection-'reserved',
          retry_revision=d.revision,
          retry_at=case when retry_revision=d.revision then retry_at else '{}'::jsonb end,
          idle_until=(case when retry_revision=d.revision then idle_until else '{}'::jsonb end) ||
            jsonb_build_object(selected::text,floor(extract(epoch from instant)*1000)+
              case when kind='radar' then 180000 else 60000 end)
          where device=target and channel=stream;
        return '{"accepted":false,"skipped":true}';
      end if;
      if kind<>'radar' and nfl_seconds ~ '^[0-9]{1,3}$' and nfl_seconds::int between 5 and 295 then
        plan:=plan || jsonb_build_object('dwell',nfl_seconds::int,'remaining',0);
      end if;
    end if;
    -- All other zero byte responses indicate failed renders.
    if image_bytes=0 and selected is not null then
      update tidbyt_private.playback set
        lease=null,lease_until=null,selection=p.selection-'reserved',
        idle_until=case when retry_revision=d.revision then idle_until else '{}'::jsonb end,
        retry_revision=d.revision,render_errors=render_errors+1,last_error_at=instant,
        retry_at=(case when retry_revision=d.revision then retry_at else '{}'::jsonb end) ||
          jsonb_build_object(selected::text,floor(extract(epoch from instant)*1000)+60000)
        where device=target and channel=stream;
      return '{"accepted":false,"skipped":true}';
    end if;
    if image_bytes is null or image_bytes not between 1 and 450000 then raise exception 'Invalid frame size'; end if;
    update tidbyt_private.playback set
      lease=null,lease_until=null,selection=plan || jsonb_build_object('previousDwell',p.selection->'dwell'),
      served_at=instant,served_id=selected,served_revision=d.revision,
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
  if spec->>'renderer' in ('rain','stocks','bitcoin','markets','pixels','movie-night','treasury','weather','forecast','indoor','inout','barometer') then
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
