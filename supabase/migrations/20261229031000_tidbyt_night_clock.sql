-- Keep the original command and frame permissions. Both night modes pause all apps.
create or replace function tidbyt_private.rotation(d tidbyt_private.devices, instant timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with times as (select to_char(instant at time zone 'America/New_York','HH24:MI') as et),
  screen as (select et, (d.display->>'night') in ('blank','clock') and tidbyt_private.in_hours(d.display,et) as dark from times),
  overrides as (
    select *, jsonb_build_object('id',id,'until',floor(extract(epoch from expires_at)*1000)) as item
    from tidbyt_private.overrides where device=d.device and started_at<=instant and (expires_at is null or expires_at>instant)
  ), candidates as (
    select r->>'id' as id, idx, p.position as pin,
      case when dark then 'Night mode' when not (r->>'enabled')::boolean then 'Disabled'
        when m.id is not null then 'Muted'
        when p.id is null and r ? 'window' and not tidbyt_private.in_hours(r->'window',et) then 'Outside schedule'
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
    'eligible',coalesce((select jsonb_agg(id order by pin,idx) from final where excluded is null),'[]'),
    'reasons',coalesce((select jsonb_object_agg(id,excluded) from final where excluded is not null),'{}'))
$$;

create or replace function tidbyt_private.command(target text, expected bigint default null, cmd jsonb default '{"type":"list"}')
returns jsonb language plpgsql set search_path = '' as $$
declare
  d tidbyt_private.devices;
  action text := cmd->>'type';
  instant timestamptz := statement_timestamp();
  row_id uuid := (cmd->>'id')::uuid;
  rec jsonb; old_row jsonb; spec jsonb; item record;
  app_key text := cmd->>'app'; ver integer := (cmd->>'version')::int;
  expires timestamptz; pos integer; ids uuid[]; slot integer;
begin
  if action='list' then
    select * into strict d from tidbyt_private.devices where device=target;
    return tidbyt_private.snapshot(d);
  end if;
  select * into strict d from tidbyt_private.devices where device=target for update;
  if d.revision is distinct from expected then raise exception 'Rotation changed. Reopen and try again.' using errcode='40001'; end if;
  if jsonb_typeof(cmd)<>'object' or octet_length(cmd::text)>34000 then raise exception 'Invalid command'; end if;
  delete from tidbyt_private.overrides where device=target and expires_at<=instant;
  select value into old_row from jsonb_array_elements(d.placements) where value->>'id'=row_id::text;
  if action in ('move','remove','mute','pin') and old_row is null then raise exception 'Unknown placement'; end if;

  case action
    when 'save' then
      rec := cmd->'row';
      if not coalesce(jsonb_typeof(rec)='object'
        and rec - array['id','app','name','enabled','seconds','window','settings']='{}'
        and rec->>'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        and jsonb_typeof(rec->'name')='string' and length(btrim(rec->>'name')) between 1 and 80
        and jsonb_typeof(rec->'enabled')='boolean'
        and jsonb_typeof(rec->'seconds')='number' and (rec->>'seconds')::int between 5 and 86400
        and (rec->>'seconds')::int % 5 = 0 and (not (rec ? 'window') or tidbyt_private.valid_hours(rec->'window')),false)
        then raise exception 'Invalid placement'; end if;
      row_id := (rec->>'id')::uuid;
      select definition into strict spec from tidbyt_private.releases where device=target and active and app=rec->>'app';
      perform tidbyt_private.check_settings(spec->>'renderer',rec->'settings');
      select value into old_row from jsonb_array_elements(d.placements) where value->>'id'=row_id::text;
      if old_row is null then
        if jsonb_array_length(d.placements)>=128 then raise exception 'Too many placements'; end if;
        if cmd ? 'copyFrom' then
          if not exists(select from jsonb_array_elements(d.placements) where value->>'id'=cmd->>'copyFrom' and value->>'app'=rec->>'app')
            then raise exception 'Invalid duplicate'; end if;
          insert into tidbyt_private.overrides(device,kind,id,expires_at,position)
            select target,o.kind,row_id,o.expires_at,1+(select max(position) from tidbyt_private.overrides where device=target and kind=o.kind)
            from tidbyt_private.overrides o where device=target and id=(cmd->>'copyFrom')::uuid;
        end if;
        d.placements := d.placements || jsonb_build_array(rec);
      else
        if old_row->>'app'<>rec->>'app' or cmd ? 'copyFrom' then raise exception 'App identity changed'; end if;
        select jsonb_agg(case when value=old_row then rec else value end order by n)
          into d.placements from jsonb_array_elements(d.placements) with ordinality t(value,n);
      end if;
    when 'remove' then
      delete from tidbyt_private.overrides where device=target and id=row_id;
      select coalesce(jsonb_agg(value order by n),'[]') into d.placements
        from jsonb_array_elements(d.placements) with ordinality t(value,n) where value->>'id'<>row_id::text;
    when 'display' then
      rec := cmd->'display';
      if not coalesce(jsonb_typeof(rec->'brightness')='number' and (rec->>'brightness')::int between 1 and 100
        and rec->>'night' in ('disabled','blank','clock') and tidbyt_private.valid_hours(rec - array['brightness','night']),false)
        then raise exception 'Invalid display settings'; end if;
      d.display := rec;
    when 'duration' then
      if jsonb_typeof(cmd->'seconds') is distinct from 'object' then raise exception 'Invalid durations'; end if;
      for item in select * from jsonb_each(cmd->'seconds') loop
        if jsonb_typeof(item.value)<>'number' or item.value::text::int not between 5 and 86400 or item.value::text::int%5<>0
          or not exists(select from jsonb_array_elements(d.placements) where value->>'id'=item.key)
          then raise exception 'Invalid duration or placement'; end if;
      end loop;
      select coalesce(jsonb_agg(case when cmd->'seconds' ? (value->>'id')
        then jsonb_set(value,'{seconds}',cmd->'seconds'->(value->>'id')) else value end order by n),'[]')
        into d.placements from jsonb_array_elements(d.placements) with ordinality t(value,n);
    when 'normal' then delete from tidbyt_private.overrides where device=target;
    when 'pin','mute' then
      if cmd->'until'='false'::jsonb then
        delete from tidbyt_private.overrides where device=target and kind=action and id=row_id;
      else
        if cmd->'until'='null'::jsonb then expires:=null;
        elsif jsonb_typeof(cmd->'until')='number' then
          expires:=to_timestamp((cmd->>'until')::bigint/1000.0);
          if expires<=instant then raise exception 'Choose a future expiry'; end if;
        else raise exception 'Missing expiry'; end if;
        -- Insert by normal position, preserving manual order among existing pins.
        with places as (select (value->>'id')::uuid as id,n from jsonb_array_elements(d.placements) with ordinality t(value,n))
        select coalesce(min(position) filter(where n>(select n from places where id=row_id)),max(position)+1,0)
          into pos from tidbyt_private.overrides join places using(id) where device=target and kind=action;
        if exists(select from tidbyt_private.overrides where device=target and kind=action and id=row_id) then
          update tidbyt_private.overrides set started_at=instant,expires_at=expires where device=target and kind=action and id=row_id;
        else
          update tidbyt_private.overrides set position=position+1 where device=target and kind=action and position>=pos;
          insert into tidbyt_private.overrides values(target,action,row_id,instant,expires,pos);
        end if;
      end if;
    when 'move' then
      if jsonb_typeof(cmd->'pinned') is distinct from 'boolean' or jsonb_typeof(cmd->'to') is distinct from 'number'
        then raise exception 'Invalid reorder'; end if;
      slot:=(cmd->>'to')::int;
      if (cmd->>'pinned')::boolean then
        select array_agg(id order by position) into ids from tidbyt_private.overrides where device=target and kind='pin';
      else
        select array_agg((value->>'id')::uuid order by n) into ids
          from jsonb_array_elements(d.placements) with ordinality t(value,n)
          where not exists(select from tidbyt_private.overrides where device=target and kind='pin' and id::text=value->>'id');
      end if;
      if not coalesce(row_id=any(ids) and slot>=0 and slot<cardinality(ids),false) then raise exception 'Invalid position'; end if;
      ids:=array_remove(ids,row_id);
      ids:=ids[1:slot] || array[row_id] || ids[slot+1:];
      if (cmd->>'pinned')::boolean then
        update tidbyt_private.overrides set position=array_position(ids,id)-1 where device=target and kind='pin';
      else
        with original as (select value,n,(value->>'id')::uuid=any(ids) as moving from jsonb_array_elements(d.placements) with ordinality t(value,n)),
        slots as (select *, count(*) filter(where moving) over(order by n) as i from original)
        select jsonb_agg(coalesce(b.value,a.value) order by a.n) into d.placements from slots a
          left join original b on a.moving and b.value->>'id'=ids[a.i]::text;
      end if;
    when 'draft' then
      spec:=cmd->'definition';
      perform tidbyt_private.check_definition(spec);
      if exists(select from tidbyt_private.releases where device=target and app=app_key and definition->>'renderer'<>spec->>'renderer')
        then raise exception 'Use a new app ID for a different renderer'; end if;
      select coalesce(max(version),0)+1 into ver from tidbyt_private.releases where device=target and app=app_key;
      insert into tidbyt_private.releases(device,app,version,definition) values(target,app_key,ver,spec);
    when 'review' then
      update tidbyt_private.releases set reviewed=true where device=target and app=app_key and version=ver returning definition into strict spec;
      perform tidbyt_private.check_definition(spec);
    when 'publish','rollback' then
      select definition into strict spec from tidbyt_private.releases
        where device=target and app=app_key and version=ver and reviewed and (action='publish' or published);
      perform tidbyt_private.check_definition(spec);
      update tidbyt_private.releases set active=false where device=target and app=app_key and active;
      update tidbyt_private.releases set active=true,published=true where device=target and app=app_key and version=ver;
    else raise exception 'Unknown command';
  end case;
  update tidbyt_private.devices set placements=d.placements,display=d.display,revision=revision+1
    where device=target returning * into d;
  insert into tidbyt_private.changes(device,revision,action) values(target,d.revision,action);
  delete from tidbyt_private.changes where device=target and revision<=d.revision-50;
  return tidbyt_private.snapshot(d) || case when action in ('draft','review')
    then jsonb_build_object('candidate',jsonb_build_object('app',app_key,'version',ver,'definition',spec)) else '{}' end;
end $$;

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
    -- Allow for a buffered image and the manager's 30-second refresh.
    'recent',served_at >= statement_timestamp() - make_interval(secs =>
      greatest(90, (selection->>'dwell')::int + 60, (selection->>'previousDwell')::int + 60)),
    'revision',served_revision,'frames',total_frames,'bytes',total_bytes))
    from tidbyt_private.playback where device=d.device and (served_at is not null or last_error_at is not null)),'{}'))
$$;

-- Night frames are not ordinary placements. Do not advance either app cursor.
-- The HTTP firmware fetches the next image when the current one starts.
-- The simulator, in contrast, fetches only after its prior timer has elapsed.
create function tidbyt_private.night_frame(display jsonb, play_at timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with wake as (
    -- Check actual minute boundaries so the clock follows New York DST.
    select min(t) as boundary from generate_series(date_trunc('minute',play_at),
      play_at + interval '90 seconds', interval '1 minute') t
    where not tidbyt_private.in_hours(display,to_char(t at time zone 'America/New_York','HH24:MI'))
  )
  select jsonb_build_object(
    'source',display->>'night',
    'brightness',case when display->>'night'='clock' then least(5,(display->>'brightness')::int) else 0 end,
    'remaining',0,
    'nightAt',floor(extract(epoch from play_at)*1000)::bigint,
    'dwell',greatest(1,least(90,ceil(extract(epoch from (boundary-play_at)))::int)))
  from wake
$$;
revoke execute on function tidbyt_private.night_frame(jsonb,timestamptz) from public,anon,authenticated;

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
  play_at timestamptz;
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
