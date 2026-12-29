-- Failures are isolated to the channel and revision that saw them.
-- Keep one retry time per placement and aggregate counts, never a per-frame log.
alter table tidbyt_private.playback
  add column retry_at jsonb not null default '{}',
  add column retry_revision bigint,
  add column render_errors bigint not null default 0,
  add column last_error_at timestamptz;

create function tidbyt_private.effective_rotation(d tidbyt_private.devices, instant timestamptz, stream text)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  original jsonb:=d.placements;
  blocked jsonb;
  result jsonb;
begin
  select jsonb_object_agg(k,'Render failed · Retrying soon')
    into blocked from tidbyt_private.playback p
    cross join lateral jsonb_each_text(p.retry_at) t(k,ms)
    where p.device=d.device and p.channel=stream and p.retry_revision=d.revision
      and ms::bigint>extract(epoch from instant)*1000;
  if blocked is null then return tidbyt_private.rotation(d,instant); end if;
  -- Reuse normal pin / schedule rules, and preserve the saved enabled flags.
  select coalesce(jsonb_agg(case when blocked ? (r->>'id') then jsonb_set(r,'{enabled}','false') else r end order by n),'[]')
    into d.placements from jsonb_array_elements(original) with ordinality rows_(r,n);
  result:=tidbyt_private.rotation(d,instant);
  return result || jsonb_build_object('rows',original,'reasons', (result->'reasons') || blocked);
end $$;
revoke execute on function tidbyt_private.effective_rotation(tidbyt_private.devices,timestamptz,text) from public,anon,authenticated;

create or replace function tidbyt_private.snapshot(d tidbyt_private.devices)
returns jsonb language sql stable set search_path = '' as $$
 select tidbyt_private.effective_rotation(d,statement_timestamp(),'screen') || jsonb_build_object(
   'catalog',coalesce((select jsonb_agg((definition - array['frames','palette']) ||
     jsonb_build_object('id',app,'version',version) order by app)
     from tidbyt_private.releases where device=d.device and active),'[]'),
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
  cache_key text; known text;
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
  -- Only deterministic, fixture-backed or static art is reusable. Future live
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
