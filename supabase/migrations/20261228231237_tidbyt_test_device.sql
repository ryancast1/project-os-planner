-- One independently provisioned test device. No changes to legacy delivery.
create schema tidbyt_private;
revoke all on schema tidbyt_private from public, anon, authenticated;
grant usage on schema tidbyt_private to authenticated, anon;

create table tidbyt_private.devices (
  device text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  revision bigint not null default 0,
  placements jsonb not null default '[]',
  display jsonb not null default '{"brightness":100,"night":"disabled","start":"22:00","end":"07:00"}',
  token_digest bytea,
  token_expires timestamptz
);
create table tidbyt_private.releases (
  device text references tidbyt_private.devices on delete cascade,
  app text not null check (app ~ '^[a-z][a-z0-9_-]{0,47}$'),
  version integer not null check(version > 0),
  definition jsonb not null,
  reviewed boolean not null default false,
  published boolean not null default false,
  active boolean not null default false,
  primary key(device,app,version),
  check (not active or published and reviewed)
);
create unique index tidbyt_one_active on tidbyt_private.releases(device,app) where active;
create table tidbyt_private.overrides (
  device text references tidbyt_private.devices on delete cascade,
  kind text check(kind in ('pin','mute')),
  id uuid,
  started_at timestamptz not null default now(),
  expires_at timestamptz,
  position integer not null,
  primary key(device,kind,id)
);
create table tidbyt_private.playback (
  device text references tidbyt_private.devices on delete cascade,
  channel text check(channel in ('simulation','screen')),
  normal_id uuid, pin_id uuid,
  lease uuid, lease_until timestamptz, selection jsonb,
  served_at timestamptz, served_id uuid, served_revision bigint,
  total_frames bigint not null default 0, total_bytes bigint not null default 0,
  primary key(device,channel)
);
create table tidbyt_private.changes (
  device text references tidbyt_private.devices on delete cascade,
  revision bigint, action text not null, changed_at timestamptz not null default now(),
  primary key(device,revision)
);
alter table tidbyt_private.devices enable row level security;
alter table tidbyt_private.releases enable row level security;
alter table tidbyt_private.overrides enable row level security;
alter table tidbyt_private.playback enable row level security;
alter table tidbyt_private.changes enable row level security;
revoke all on all tables in schema tidbyt_private from public, anon, authenticated;

-- Only these fixed renderers can be used. All test releases are private.
create function tidbyt_private.check_settings(renderer text, s jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(jsonb_typeof(s)='object' and case renderer
    when 'rain' then s - array['sample','accent']='{}' and s->>'sample' in ('Wet','Dry')
      and s->>'accent' ~ '^#[0-9a-fA-F]{6}$'
    when 'stocks' then s - array['market','symbol']='{}' and jsonb_typeof(s->'symbol')='string'
      and case when s->>'market'='symbol' then s->>'symbol' ~ '^[A-Z][A-Z0-9.-]{0,11}$'
        else s->>'market' in ('dow','sp500','nasdaq') and s->>'symbol'='' end
    when 'bitcoin' then s='{}'
    when 'pixels' then s='{}'
    else false end,false) then raise exception 'Invalid app settings'; end if;
end $$;

create function tidbyt_private.check_definition(d jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare f jsonb; line jsonb; ch text;
begin
  if not coalesce(jsonb_typeof(d)='object' and octet_length(d::text)<=32768
    and jsonb_typeof(d->'name')='string' and length(btrim(d->>'name')) between 1 and 80
    and d->>'privacy'='private' and d ?& array['renderer','defaults'],false)
    then raise exception 'Invalid private app definition'; end if;
  perform tidbyt_private.check_settings(d->>'renderer',d->'defaults');
  if d->>'renderer'='pixels' then
    if not coalesce(d - array['name','renderer','privacy','defaults','palette','frames','delayMs']='{}'
      and jsonb_typeof(d->'palette')='object' and jsonb_typeof(d->'frames')='array'
      and jsonb_array_length(d->'frames') between 1 and 16
      and jsonb_typeof(d->'delayMs')='number' and d->>'delayMs' ~ '^[0-9]+$'
      and (d->>'delayMs')::int between 100 and 5000,false)
      then raise exception 'Invalid frame sequence'; end if;
    if exists (select from jsonb_each_text(d->'palette') where key !~ '^[a-zA-Z0-9]$'
        or value is null or value !~ '^#[0-9a-fA-F]{6}$') then raise exception 'Invalid palette'; end if;
    for f in select value from jsonb_array_elements(d->'frames') loop
      if jsonb_typeof(f)<>'array' or jsonb_array_length(f) not between 1 and 32
        or length(f->>0) not between 1 and 64 then raise exception 'Invalid frame size'; end if;
      for line in select value from jsonb_array_elements(f) loop
        if jsonb_typeof(line)<>'string' or length(line#>>'{}')<>length(f->>0)
          then raise exception 'Invalid pixel row'; end if;
        foreach ch in array string_to_array(line#>>'{}',null) loop
          if ch<>'.' and not (d->'palette' ? ch) then raise exception 'Unknown pixel'; end if;
        end loop;
      end loop;
    end loop;
  elsif d - array['name','renderer','privacy','defaults'] <> '{}' then raise exception 'Unexpected fields';
  end if;
end $$;

create function tidbyt_private.valid_hours(w jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(w)='object' and w - array['start','end']='{}'
    and w->>'start' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and w->>'end' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and w->>'start'<>w->>'end',false)
$$;
create function tidbyt_private.in_hours(w jsonb, local_time text)
returns boolean language sql immutable set search_path = '' as $$
  select case when w->>'start'<w->>'end' then local_time>=w->>'start' and local_time<w->>'end'
    else local_time>=w->>'start' or local_time<w->>'end' end
$$;

-- Evaluated from absolute expiry times and New York wall time on every request.
create function tidbyt_private.rotation(d tidbyt_private.devices, instant timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  with times as (select to_char(instant at time zone 'America/New_York','HH24:MI') as et),
  screen as (select et, d.display->>'night'='blank' and tidbyt_private.in_hours(d.display,et) as dark from times),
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

create function tidbyt_private.snapshot(d tidbyt_private.devices)
returns jsonb language sql stable set search_path = '' as $$
 select tidbyt_private.rotation(d,statement_timestamp()) || jsonb_build_object(
   'catalog',coalesce((select jsonb_agg((definition - array['frames','palette']) ||
     jsonb_build_object('id',app,'version',version) order by app)
     from tidbyt_private.releases where device=d.device and active),'[]'),
   'playback',coalesce((select jsonb_object_agg(channel,jsonb_build_object('at',floor(extract(epoch from served_at)*1000),
    'id',served_id,'revision',served_revision,'frames',total_frames,'bytes',total_bytes))
    from tidbyt_private.playback where device=d.device and served_at is not null),'{}'))
$$;

-- This internal entry point is callable directly by the project administrator
-- (including the SQL connector). Site callers pass through the owner check below.
create function tidbyt_private.command(target text, expected bigint default null, cmd jsonb default '{"type":"list"}')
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
        and rec->>'night' in ('disabled','blank') and tidbyt_private.valid_hours(rec - array['brightness','night']),false)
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

create function tidbyt_private.manage(target text, expected bigint, cmd jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists(select from tidbyt_private.devices where device=target and owner_id=auth.uid())
    then raise exception 'Device access denied' using errcode='42501'; end if;
  return tidbyt_private.command(target,expected,cmd);
end $$;
create function public.tidbyt_manage(target text, expected bigint default null, cmd jsonb default '{"type":"list"}')
returns jsonb language sql security invoker set search_path = '' as $$
  select tidbyt_private.manage(target,expected,cmd)
$$;

create function tidbyt_private.definition_for_owner(target text, app_key text, release_version int)
returns jsonb language plpgsql security definer stable set search_path = '' as $$
declare spec jsonb;
begin
  select r.definition into strict spec from tidbyt_private.releases r join tidbyt_private.devices d using(device)
    where d.owner_id=auth.uid() and d.device=target and r.app=app_key
      and (case when release_version is null then r.active else r.version=release_version end);
  return spec;
end $$;
create function public.tidbyt_definition(target text,app_key text,release_version int default null)
returns jsonb language sql security invoker stable set search_path = '' as $$
  select tidbyt_private.definition_for_owner(target,app_key,release_version)
$$;

-- Reserve briefly, render outside the transaction, then confirm. A failed render
-- cannot advance the cursor. Configuration, expiry and eligibility are rechecked.
create function tidbyt_private.frame(target text, proof text, ticket uuid, image_bytes int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d tidbyt_private.devices;
  p tidbyt_private.playback;
  stream text := case when proof is null then 'simulation' else 'screen' end;
  instant timestamptz := clock_timestamp();
  state jsonb; chosen jsonb; plan jsonb; spec jsonb;
  candidates uuid[]; previous uuid; selected uuid;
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
  state:=tidbyt_private.rotation(d,instant);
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
  if ticket is not null then
    if p.lease is distinct from ticket or p.lease_until<=instant or p.selection->'reserved' is distinct from plan
      then return '{"accepted":false}'; end if;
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
  ticket:=gen_random_uuid();
  update tidbyt_private.playback set lease=ticket,lease_until=instant+interval '8 seconds',
    selection=coalesce(p.selection,'{}') || jsonb_build_object('reserved',plan)
    where device=target and channel=stream;
  return plan || jsonb_build_object('ticket',ticket,'row',chosen,'definition',spec);
end $$;
create function public.tidbyt_frame(target text,proof text default null,ticket uuid default null,image_bytes int default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select tidbyt_private.frame(target,proof,ticket,image_bytes)
$$;

revoke execute on all functions in schema tidbyt_private from public,anon,authenticated;
revoke execute on function public.tidbyt_manage(text,bigint,jsonb),public.tidbyt_definition(text,text,int),
  public.tidbyt_frame(text,text,uuid,int) from public,anon,authenticated;
grant execute on function tidbyt_private.manage(text,bigint,jsonb),public.tidbyt_manage(text,bigint,jsonb),
  tidbyt_private.definition_for_owner(text,text,int),public.tidbyt_definition(text,text,int) to authenticated;
grant execute on function tidbyt_private.frame(text,text,uuid,int),public.tidbyt_frame(text,text,uuid,int) to authenticated,anon;
