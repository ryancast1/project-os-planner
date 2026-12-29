-- Run as postgres. Clone the fixture in a transaction. No live credential is read or modified.
begin;
do $$
declare
  target constant text:='rollback-only-screen';
  proof text:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  d tidbyt_private.devices;
  s jsonb; reservation jsonb; cached jsonb; artwork jsonb;
  a text; b text; first_key text;
begin
  insert into tidbyt_private.devices(device,owner_id,placements,token_digest,token_expires)
  select target,owner_id,placements,sha256(convert_to(proof,'UTF8')),now()+interval '1 minute'
    from tidbyt_private.devices where device='nyc-test' returning * into strict d;
  insert into tidbyt_private.releases(device,app,version,definition,active,published,reviewed)
    select target,app,version,definition,active,published,reviewed from tidbyt_private.releases where device='nyc-test' and active;
  perform set_config('request.jwt.claim.sub',d.owner_id::text,true);
  a:=d.placements#>>'{0,id}'; b:=d.placements#>>'{1,id}';
  s:=tidbyt_private.command(target,0,jsonb_build_object('type','pin','id',a,'until',null));
  reservation:=public.tidbyt_frame(target,proof);
  assert reservation->>'id'=a;
  first_key:=reservation->>'cacheKey';
  assert length(first_key)=64;
  assert public.tidbyt_frame(target,proof,(reservation->>'ticket')::uuid,472)->>'accepted'='true';
  perform set_config('request.headers',jsonb_build_object('x-tidbyt-cached',first_key)::text,true);
  cached:=public.tidbyt_frame(target,proof);
  assert cached->>'cached'='true' and not cached ? 'definition';
  assert public.tidbyt_frame(target,proof,(cached->>'ticket')::uuid,0)->>'skipped'='true';
  assert public.tidbyt_frame(target,proof,(cached->>'ticket')::uuid,0)->>'accepted'='false';
  s:=tidbyt_private.command(target);
  assert s#>>'{eligible,0}'=b and s#>>'{pins,0,id}'=a;
  assert s#>>'{playback,screen,frames}'='1' and s#>>'{playback,screen,errors}'='1';
  assert tidbyt_private.effective_rotation(d,clock_timestamp()+interval '61 seconds','screen')#>>'{eligible,0}'=a;
  reservation:=public.tidbyt_frame(target,null);
  assert reservation->>'id'=a and reservation->>'cacheKey'<>first_key;
  reservation:=public.tidbyt_frame(target,proof);
  assert reservation->>'id'=b;
  update tidbyt_private.playback set lease_until=clock_timestamp()-interval '1 second' where device=target and channel='screen';
  assert public.tidbyt_frame(target,proof,(reservation->>'ticket')::uuid,230)->>'accepted'='false';
  assert public.tidbyt_frame(target,proof)->>'id'=b;

  -- A new revision clears the cooldown, and a change to app settings invalidates old images.
  s:=tidbyt_private.command(target,1,jsonb_build_object('type','save','row',jsonb_set(d.placements->0,'{settings,accent}','"#ff8000"')));
  reservation:=public.tidbyt_frame(target,proof);
  assert reservation->>'id'=a and reservation->>'cacheKey'<>first_key;
  assert reservation#>>'{row,settings,accent}'='#ff8000';
  assert public.tidbyt_frame(target,proof,(reservation->>'ticket')::uuid,474)->>'accepted'='true';
  assert s#>>'{playback,screen,frames}'='1';
  update tidbyt_private.devices set token_digest=null where device=target;
  begin
    perform public.tidbyt_frame(target,proof);
    raise exception 'Revoked credential accepted';
  exception when insufficient_privilege then null; end;
  -- Create, preview, publish, revise and roll back one independent app via the chat interface.
  for v in 1..2 loop
    artwork:=jsonb_build_object('renderer','pixels','privacy','private','name','Rain drop','defaults','{}'::jsonb,
      'frames','[[".a.","aaa",".a."]]'::jsonb,'delayMs',500,
      'palette',jsonb_build_object('a',case v when 1 then '#1eebb8' else '#ff8000' end));
    s:=tidbyt_private.command(target,(s->>'revision')::bigint,jsonb_build_object('type','draft','app','drop','definition',artwork));
    assert tidbyt_private.preview(target,'drop',v)->'palette'=artwork->'palette';
    s:=tidbyt_private.command(target,(s->>'revision')::bigint,jsonb_build_object('type','review','app','drop','version',v));
    s:=tidbyt_private.command(target,(s->>'revision')::bigint,jsonb_build_object('type','publish','app','drop','version',v));
    assert tidbyt_private.preview(target,'drop')->>'version'=v::text;
  end loop;
  s:=tidbyt_private.command(target,(s->>'revision')::bigint,'{"type":"rollback","app":"drop","version":1}');
  assert tidbyt_private.preview(target,'drop')#>>'{palette,a}'='#1eebb8';
  assert s->'rows'=jsonb_set(d.placements,'{0,settings,accent}','"#ff8000"');
end $$;
rollback;
