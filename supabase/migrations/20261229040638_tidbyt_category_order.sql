-- Category layout defines playback order. Pins filter this order.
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
        when coalesce(r->>'category',tidbyt_private.default_category(r->>'app')) = any(d.muted_categories)
          then 'Category muted'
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
    'eligible',coalesce((select jsonb_agg(id order by section_index,idx) from final where excluded is null),'[]'),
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
  expires timestamptz; pos integer; ids uuid[]; slot integer; offsets integer[];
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
  if action in ('move','remove','mute','pin','categorize') and old_row is null then raise exception 'Unknown placement'; end if;

  case action
    when 'save' then
      rec := cmd->'row';
      if not coalesce(jsonb_typeof(rec)='object'
        and rec - array['id','app','name','enabled','seconds','window','settings','category']='{}'
        and (not (rec ? 'category') or rec->>'category' in ('Weather','Markets','Personal','Fun','None'))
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
        -- Older clients can edit an assigned placement without losing its group.
        if old_row ? 'category' and not (rec ? 'category') then
          rec:=rec || jsonb_build_object('category',old_row->'category');
        end if;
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
    when 'normal' then
      delete from tidbyt_private.overrides where device=target;
      d.muted_categories:='{}';
    when 'categorize' then
      if (cmd->>'category' in ('Weather','Markets','Personal','Fun','None')) is not true then
        raise exception 'Invalid category';
      end if;
      rec:=jsonb_set(old_row,'{category}',cmd->'category');
      if cmd ? 'to' and cmd->>'category'<>'None' then
        -- Remove the moving placement before finding its new category-relative slot.
        if jsonb_typeof(cmd->'to')<>'number' or (cmd->>'to') !~ '^[0-9]+$' then
          raise exception 'Invalid category position';
        end if;
        slot:=(cmd->>'to')::int;
        select coalesce(jsonb_agg(value order by n),'[]') into d.placements
          from jsonb_array_elements(d.placements) with ordinality t(value,n) where value<>old_row;
        select coalesce(array_agg((n-1)::int order by n),'{}') into offsets
          from jsonb_array_elements(d.placements) with ordinality t(value,n)
          where coalesce(value->>'category',tidbyt_private.default_category(value->>'app'))=cmd->>'category';
        if slot>cardinality(offsets) then raise exception 'Invalid category position'; end if;
        pos:=coalesce(offsets[slot+1],jsonb_array_length(d.placements));
        d.placements:=jsonb_insert(d.placements,array[pos::text],rec);
      else
        select jsonb_agg(case when value=old_row then rec else value end order by n)
          into d.placements from jsonb_array_elements(d.placements) with ordinality t(value,n);
      end if;
    when 'categoryMute' then
      if (cmd->>'category' in ('Weather','Markets','Personal','Fun')) is not true
        or jsonb_typeof(cmd->'muted') is distinct from 'boolean' then
        raise exception 'Invalid category mute';
      end if;
      d.muted_categories:=array_remove(d.muted_categories,cmd->>'category');
      if (cmd->>'muted')::boolean then
        d.muted_categories:=array_append(d.muted_categories,cmd->>'category');
      end if;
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
  -- An ordinary save keeps a standalone app in its current slot. Drops use a
  -- zero-based slot in the layout after removing the app being moved.
  if action in ('save','categorize','remove') then
    if action='remove' or rec->>'category' is distinct from 'None' then
      d.category_layout:=array_remove(d.category_layout,row_id::text);
    elsif action='categorize' or not row_id::text=any(d.category_layout) then
      d.category_layout:=array_remove(d.category_layout,row_id::text);
      slot:=case when action='categorize' then (cmd->>'to')::int end;
      slot:=coalesce(slot,cardinality(d.category_layout));
      if slot not between 0 and cardinality(d.category_layout) then raise exception 'Invalid position'; end if;
      d.category_layout:=d.category_layout[1:slot] || array[row_id::text] || d.category_layout[slot+1:];
    end if;
  end if;
  update tidbyt_private.devices set placements=d.placements,display=d.display,category_layout=d.category_layout,
    muted_categories=d.muted_categories,revision=revision+1
    where device=target returning * into d;
  insert into tidbyt_private.changes(device,revision,action) values(target,d.revision,action);
  delete from tidbyt_private.changes where device=target and revision<=d.revision-50;
  return tidbyt_private.snapshot(d) || case when action in ('draft','review')
    then jsonb_build_object('candidate',jsonb_build_object('app',app_key,'version',ver,'definition',spec)) else '{}' end;
end $$;
