-- Disposable three-app fixture only. Exercise both the manager and the frame selector.
begin;
do $$
declare
  s jsonb;
  token text;
  a text;
  b text;
  c text;
  muted jsonb;
  orig jsonb;
  frame jsonb;
  before_rev int;
begin
  select owner_id::text into strict token from tidbyt_private.devices where device='nyc-test';
  perform set_config('request.jwt.claim.sub',token,true);
  s:=public.tidbyt_manage('nyc-test');
  before_rev:=(s->>'revision')::int;
  orig:=s->'rows';
  a:=orig#>>'{0,id}'; b:=orig#>>'{1,id}'; c:=orig#>>'{2,id}';
  assert s->'mutedCategories'='[]'::jsonb;
  assert s->'catalog' @> '[{"id":"rain","defaultCategory":"Weather"},{"id":"stocks","defaultCategory":"Markets"}]';
  assert tidbyt_private.default_category('subway')='Personal' and tidbyt_private.default_category('skyline')='Fun';

  s:=public.tidbyt_manage('nyc-test',before_rev,jsonb_build_object('type','pin','id',b,'until',null));
  s:=public.tidbyt_manage('nyc-test',before_rev+1,jsonb_build_object('type','mute','id',c,'until',floor(extract(epoch from now()+interval '1 hour')*1000)));
  muted:=s->'mutes';
  s:=public.tidbyt_manage('nyc-test',before_rev+2,'{"type":"categoryMute","category":"Markets","muted":true}');
  assert s->'eligible'=jsonb_build_array(a) and s->'rows'=orig;
  assert s->'mutedCategories'='["Markets"]' and s->'mutes'=muted and s#>>'{pins,0,id}'=b;
  frame:=public.tidbyt_frame('nyc-test',null);
  assert frame->>'id'=a;
  assert public.tidbyt_frame('nyc-test',null,(frame->>'ticket')::uuid,300)->>'accepted'='true';

  s:=public.tidbyt_manage('nyc-test',before_rev+3,jsonb_build_object('type','categorize','id',b,'category','Fun'));
  assert s->'eligible'=jsonb_build_array(b);
  assert s->'rows'=jsonb_set(orig,'{1,category}','"Fun"');
  s:=public.tidbyt_manage('nyc-test',before_rev+4,jsonb_build_object('type','save','row',orig->1));
  assert s#>>'{rows,1,category}'='Fun';
  s:=public.tidbyt_manage('nyc-test',before_rev+5,jsonb_build_object('type','save','row',(orig->1)||'{"category":"Markets"}'::jsonb));
  assert s->'eligible'=jsonb_build_array(a);
  s:=public.tidbyt_manage('nyc-test',before_rev+6,'{"type":"categoryMute","category":"Markets","muted":false}');
  assert s->'eligible'=jsonb_build_array(b) and s->'mutes'=muted;
  s:=public.tidbyt_manage('nyc-test',before_rev+7,'{"type":"categoryMute","category":"Fun","muted":true}');
  s:=public.tidbyt_manage('nyc-test',before_rev+8,'{"type":"normal"}');
  assert s->'mutedCategories'='[]' and s->'eligible'=jsonb_build_array(a,b,c);
  begin
    perform public.tidbyt_manage('nyc-test',before_rev+9,'{"type":"categoryMute","category":"Other","muted":true}');
    raise exception 'Invalid category accepted' using errcode='P0004';
  exception when raise_exception then null; end;
  begin
    perform public.tidbyt_manage('nyc-test',before_rev+9,jsonb_build_object('type','categorize','id',a,'category','Other'));
    raise exception 'Invalid assignment accepted' using errcode='P0004';
  exception when raise_exception then null; end;
  s:=public.tidbyt_manage('nyc-test',before_rev+9,jsonb_build_object('type','categorize','id',a,'category','None','to',1));
  assert s->'categoryLayout'=jsonb_build_array('Weather',a,'Markets','Personal','Fun');
  s:=public.tidbyt_manage('nyc-test',before_rev+10,'{"type":"categoryMute","category":"Weather","muted":true}');
  assert s->'eligible'=jsonb_build_array(a,b,c);
  s:=public.tidbyt_manage('nyc-test',before_rev+11,jsonb_build_object('type','categorize','id',a,'category','None','to',0));
  assert s#>>'{categoryLayout,0}'=a;
  s:=public.tidbyt_manage('nyc-test',before_rev+12,jsonb_build_object('type','save','row',(orig->1)||'{"category":"None"}'::jsonb));
  assert s->'categoryLayout'=jsonb_build_array(a,'Weather','Markets','Personal','Fun',b);
  s:=public.tidbyt_manage('nyc-test',before_rev+13,jsonb_build_object('type','save','row',s#>'{rows,0}'));
  assert s#>>'{categoryLayout,0}'=a;
  s:=public.tidbyt_manage('nyc-test',before_rev+14,jsonb_build_object('type','categorize','id',a,'category','Weather'));
  assert s->'eligible'=jsonb_build_array(c,b);
  assert s->'categoryLayout'=jsonb_build_array('Weather','Markets','Personal','Fun',b);
  s:=public.tidbyt_manage('nyc-test',before_rev+15,jsonb_build_object('type','remove','id',b));
  assert s->'categoryLayout'='["Weather","Markets","Personal","Fun"]';
end $$;
rollback;

-- The same order should drive normal playback and any subset selected by pins.
begin;
do $$
declare
  s jsonb:=tidbyt_private.command('nyc-test');
  rev int:=(s->>'revision')::int;
  a text:=s#>>'{rows,0,id}'; b text:=s#>>'{rows,1,id}'; c text:=s#>>'{rows,2,id}';
begin
  s:=tidbyt_private.command('nyc-test',rev,jsonb_build_object('type','categorize','id',c,'category','Markets','to',0));
  assert s->'eligible'=jsonb_build_array(a,c,b);
  s:=tidbyt_private.command('nyc-test',rev+1,jsonb_build_object('type','pin','id',b,'until',null));
  s:=tidbyt_private.command('nyc-test',rev+2,jsonb_build_object('type','pin','id',c,'until',null));
  assert s->'eligible'=jsonb_build_array(c,b);
  s:=tidbyt_private.command('nyc-test',rev+3,jsonb_build_object('type','categorize','id',c,'category','Markets','to',1));
  assert s->'eligible'=jsonb_build_array(b,c);
  s:=tidbyt_private.command('nyc-test',rev+4,'{"type":"normal"}');
  s:=tidbyt_private.command('nyc-test',rev+5,jsonb_build_object('type','categorize','id',a,'category','Markets','to',1));
  assert s->'eligible'=jsonb_build_array(b,a,c);
  s:=tidbyt_private.command('nyc-test',rev+6,jsonb_build_object('type','categorize','id',b,'category','None','to',4));
  s:=tidbyt_private.command('nyc-test',rev+7,jsonb_build_object('type','categorize','id',a,'category','None','to',5));
  assert s->'eligible'=jsonb_build_array(c,b,a);
  s:=tidbyt_private.command('nyc-test',rev+8,jsonb_build_object('type','categorize','id',a,'category','None','to',4));
  assert s->'eligible'=jsonb_build_array(c,a,b);
end $$;
rollback;
