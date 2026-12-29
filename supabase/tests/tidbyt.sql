-- Run as postgres after provisioning nyc-test. All mutations roll back.
begin;
do $$
declare
  d tidbyt_private.devices; id uuid;
begin
  select * into strict d from tidbyt_private.devices where device='nyc-test';
  perform set_config('request.jwt.claim.sub',d.owner_id::text,true);
  id:=(d.placements#>>'{0,id}')::uuid;
  d.placements:=jsonb_build_array((d.placements->0)||'{"window":{"start":"22:00","end":"03:00"}}'::jsonb);
  assert tidbyt_private.rotation(d,'2026-11-01 05:30Z')->'eligible'=jsonb_build_array(id);
  assert tidbyt_private.rotation(d,'2026-11-01 06:30Z')->'eligible'=jsonb_build_array(id);
  assert tidbyt_private.rotation(d,'2026-03-08 06:59Z')->'eligible'=jsonb_build_array(id);
  assert tidbyt_private.rotation(d,'2026-03-08 07:00Z')->'eligible'='[]'::jsonb;
  insert into tidbyt_private.overrides values('nyc-test','pin',id,'2026-03-08 07:00Z','2026-03-08 08:00Z',0);
  assert tidbyt_private.rotation(d,'2026-03-08 07:30Z')->'eligible'=jsonb_build_array(id);
  assert tidbyt_private.rotation(d,'2026-03-08 08:00Z')->'eligible'='[]'::jsonb;
end $$;
set local role authenticated;
do $$
declare
  s jsonb:=public.tidbyt_manage('nyc-test');
  rev int:=(s->>'revision')::int;
  a text:=s#>>'{rows,0,id}'; b text:=s#>>'{rows,1,id}'; c text:=s#>>'{rows,2,id}';
  lease jsonb; v int; op jsonb;
begin
  assert a is not null and b is not null and c is not null;
  begin
    perform public.tidbyt_manage('nyc-test',rev-1,'{"type":"normal"}');
    raise exception 'Stale revision accepted';
  exception when serialization_failure then null; end;
  foreach op in array array[
    jsonb_build_object('type','duration','seconds',jsonb_build_object(a,4)),
    jsonb_build_object('type','duration','seconds',jsonb_build_object(a,86401)),
    '{"type":"display","display":{"brightness":0}}'::jsonb,
    '{"type":"draft","app":"bad","definition":{"name":"Bad","privacy":"private","renderer":"pixels","defaults":{},"frames":[["x"]],"palette":{},"delayMs":500}}'::jsonb,
    jsonb_build_object('type','pin','id',a,'until',1)
  ] loop
    begin
      perform public.tidbyt_manage('nyc-test',rev,op);
      raise exception 'Invalid command accepted' using errcode='P0004';
    exception when raise_exception then null; end;
  end loop;
  s:=public.tidbyt_manage('nyc-test',rev,jsonb_build_object('type','duration','seconds',jsonb_build_object(a,13)));
  assert s#>>'{rows,0,seconds}'='13';
  s:=public.tidbyt_manage('nyc-test',rev+1,jsonb_build_object('type','save','row',(s#>'{rows,0}')||'{"seconds":8}'));
  assert s#>>'{rows,0,seconds}'='8';
  s:=public.tidbyt_manage('nyc-test',rev+2,'{"type":"normal"}');
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','move','pinned',false,'to',1,'id',a));
  assert s#>>'{rows,1,id}'=a;
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','pin','id',a,'until',null));
  assert s->'eligible'=jsonb_build_array(a);
  lease:=public.tidbyt_frame('nyc-test');
  assert lease->>'id'=a and lease->>'dwell'='8';
  assert public.tidbyt_frame('nyc-test')->>'busy'='true';
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','pin','id',b,'until',null));
  assert public.tidbyt_frame('nyc-test',null,(lease->>'ticket')::uuid,472)->>'accepted'='false';
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','move','id',a,'to',0,'pinned',true));
  assert s->'eligible'=jsonb_build_array(a,b);
  lease:=public.tidbyt_frame('nyc-test');
  assert lease->>'id'=a;
  assert public.tidbyt_frame('nyc-test',null,(lease->>'ticket')::uuid,472)->>'accepted'='true';
  assert public.tidbyt_frame('nyc-test',null,(lease->>'ticket')::uuid,472)->>'accepted'='false';
  assert public.tidbyt_frame('nyc-test')->>'id'=b;
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','mute','id',a,'until',floor(extract(epoch from now())*1000)+60000));
  assert s->'eligible'=jsonb_build_array(b);
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','mute','id',b,'until',null));
  assert s->'eligible'=jsonb_build_array(c);
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','duration','seconds',jsonb_build_object(c,600)));
  for i in 1..3 loop
    lease:=public.tidbyt_frame('nyc-test');
    assert (lease->>'dwell')::int=(case when i<3 then 295 else 10 end);
    assert public.tidbyt_frame('nyc-test',null,(lease->>'ticket')::uuid,236)->>'accepted'='true';
  end loop;
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,'{"type":"display","display":{"brightness":53,"night":"disabled","start":"22:00","end":"07:00"}}');
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','save','copyFrom',a,'row',(s#>'{rows,1}')||jsonb_build_object('id',gen_random_uuid())));
  assert jsonb_array_length(s->'pins')=3;
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','remove','id',s#>>'{rows,3,id}'));
  assert jsonb_array_length(s->'pins')=2;
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,'{"type":"draft","app":"check","definition":{"name":"Check","renderer":"pixels","privacy":"private","defaults":{},"palette":{"a":"#00ffff"},"frames":[["a..","..a"]],"delayMs":500}}');
  v:=(s#>>'{candidate,version}')::int;
  begin
    perform public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','publish','app','check','version',v));
    raise exception 'Published without review';
  exception when no_data_found then null; end;
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','review','app','check','version',v));
  s:=public.tidbyt_manage('nyc-test',(s->>'revision')::int,jsonb_build_object('type','publish','app','check','version',v));
  assert public.tidbyt_definition('nyc-test','check')->>'renderer'='pixels';
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin
    perform public.tidbyt_manage('nyc-test');
    raise exception 'Wrong owner could list';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.tidbyt_manage('nyc-test');
    raise exception 'Anonymous management access';
  exception when insufficient_privilege then null; end;
  begin
    perform public.tidbyt_frame('nyc-test',repeat('x',64));
    raise exception 'Bad device proof accepted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
