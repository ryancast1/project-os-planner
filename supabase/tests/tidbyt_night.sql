-- Disposable database with the synthetic nyc-test fixture only.
begin;
do $$
declare
  target constant text := 'night-sample';
  proof text := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
  d tidbyt_private.devices;
  preset jsonb := '{"brightness":50,"night":"clock","start":"23:00","end":"07:00"}';
  live jsonb;
  r jsonb;
  s jsonb;
  start_at timestamp := clock_timestamp() at time zone 'America/New_York';
begin
  insert into tidbyt_private.devices(device,owner_id,placements,display,token_digest,token_expires)
    select target,owner_id,placements,preset,sha256(convert_to(proof,'UTF8')),now()+interval '10 minutes'
    from tidbyt_private.devices where device='nyc-test' returning * into strict d;
  insert into tidbyt_private.releases(device,app,version,definition,active,published,reviewed)
    select target,app,version,definition,active,published,reviewed from tidbyt_private.releases where device='nyc-test' and active;
  perform set_config('request.jwt.claim.sub',d.owner_id::text,true);
  assert tidbyt_private.rotation(d,'2026-12-29 03:59Z')->>'dark'='false';
  assert tidbyt_private.rotation(d,'2026-12-29 04:00Z')->'eligible'='[]'::jsonb;
  assert tidbyt_private.rotation(d,'2026-12-29 12:00Z')->>'dark'='false';
  assert tidbyt_private.night_frame(preset,'2026-12-29 11:59:42Z')->>'dwell'='18';
  assert tidbyt_private.night_frame(preset,'2026-12-29 12:00Z')->>'dwell'='1';
  assert tidbyt_private.night_frame(preset,'2026-03-08 06:59:30Z')->>'dwell'='90';
  assert tidbyt_private.night_frame(preset,'2026-11-01 05:59:30Z')->>'dwell'='90';
  assert tidbyt_private.night_frame(preset || '{"brightness":2}','2026-12-29 05:00Z')->>'brightness'='2';

  live:=preset || jsonb_build_object('start',to_char(start_at-interval '1 hour','HH24:MI'),
                                     'end',to_char(start_at+interval '1 hour','HH24:MI'));
  s:=tidbyt_private.command(target,0,jsonb_build_object('type','pin','id',d.placements#>>'{0,id}','until',null));
  s:=tidbyt_private.command(target,1,jsonb_build_object('type','display','display',live));
  assert s->'eligible'='[]'::jsonb and s->>'dark'='true';
  r:=public.tidbyt_frame(target,proof);
  assert r->>'source'='clock' and r->>'dwell'='90' and r->>'brightness'='5' and r->>'id' is null;
  assert public.tidbyt_frame(target,proof)->>'busy'='true';
  assert public.tidbyt_frame(target,proof,(r->>'ticket')::uuid,240)->>'accepted'='true';
  assert tidbyt_private.command(target)#>>'{playback,screen,recent}'='true';
  r:=public.tidbyt_frame(target,proof);
  assert (r->>'nightAt')::bigint/1000-extract(epoch from clock_timestamp()) between 88 and 91;
  s:=public.tidbyt_frame(target,null);
  assert abs((s->>'nightAt')::bigint/1000-extract(epoch from clock_timestamp()))<2;
  s:=tidbyt_private.command(target,2,jsonb_build_object('type','display','display',live || '{"night":"blank"}'));
  assert public.tidbyt_frame(target,proof,(r->>'ticket')::uuid,240)->>'accepted'='false';
  r:=public.tidbyt_frame(target,proof);
  assert r->>'source'='blank' and r->>'brightness'='0' and r->>'dwell'='90';
  assert public.tidbyt_frame(target,proof,(r->>'ticket')::uuid,52)->>'accepted'='true';
  update tidbyt_private.playback set served_at=now()-interval '2 minutes' where device=target;
  assert tidbyt_private.command(target)#>>'{playback,screen,recent}'='true';
  update tidbyt_private.playback set served_at=now()-interval '3 minutes' where device=target;
  assert tidbyt_private.command(target)#>>'{playback,screen,recent}'='false';
  s:=tidbyt_private.command(target,3,jsonb_build_object('type','display','display',live || '{"night":"disabled"}'));
  r:=public.tidbyt_frame(target,proof);
  assert r->>'id'=d.placements#>>'{0,id}' and r->>'brightness'='50' and not r ? 'nightAt';
end $$;
rollback;
